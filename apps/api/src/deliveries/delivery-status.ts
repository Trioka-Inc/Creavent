import { ConflictException } from '@nestjs/common';
import { marketOrderNumber, orderNumber } from '@creavent/shared';
import { writeAuditLog } from '../audit/audit-log.js';
import { appConfig } from '../config.js';
import type { DeliveryStatus, Prisma } from '../generated/prisma/client.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import { changeMarketOrderStatus, shopList } from '../orders/market-order-status.js';
import { queueStaffAlert } from '../orders/order-status.js';
import type { Tx } from '../prisma/prisma.service.js';

// The delivery status changes (docs/event-shop/01-data-and-api.md §3.4): the move to staff when a staff_maxim order
// is paid, staff's steps in the console (03 §4.4), and the book-delivery and refresh jobs' moves for an automated
// provider (03 §3.4, B8). Courier updates that skip steps are walked one step at a time (delivery-jobs.ts).
export type DeliveryAction = 'start_booking' | 'retry_booking' | 'book' | 'assign_rider' | 'pick_up' | 'deliver' | 'hand_to_staff' | 'cancel' | 'fail';

export const STALE_DELIVERY = 'This delivery changed. Reload to see the latest.';

const actions: Record<DeliveryAction, { from: DeliveryStatus[]; to: DeliveryStatus; at?: 'bookedAt' | 'riderAssignedAt' | 'pickedUpAt' | 'deliveredAt' | 'failedAt' | 'canceledAt' }> = {
  // The book-delivery job's claim, and its way back when the courier confirmed nothing was booked (03 §3.4).
  start_booking: { from: ['pending'], to: 'booking' },
  retry_booking: { from: ['booking'], to: 'pending' },
  book: { from: ['booking', 'needs_staff'], to: 'booked', at: 'bookedAt' },
  assign_rider: { from: ['booked'], to: 'rider_assigned', at: 'riderAssignedAt' },
  pick_up: { from: ['rider_assigned'], to: 'picked_up', at: 'pickedUpAt' },
  deliver: { from: ['picked_up'], to: 'delivered', at: 'deliveredAt' },
  // From pending when a staff_maxim order is paid; from any active step when the courier can't go on (03 §3.6).
  // Staff send one back only from booked or rider_assigned (admin-deliveries.service.ts): after pickup the goods
  // are with the rider, so a delivery that doesn't arrive fails (00 §4).
  hand_to_staff: { from: ['pending', 'booking', 'booked', 'rider_assigned', 'picked_up'], to: 'needs_staff' },
  // Never after pickup (00 §4). Staff end a courier's delivery this way to book it by hand instead (03 §3.6).
  cancel: { from: ['pending', 'booking', 'booked', 'rider_assigned', 'needs_staff'], to: 'canceled', at: 'canceledAt' },
  fail: { from: ['booked', 'rider_assigned', 'picked_up', 'needs_staff'], to: 'failed', at: 'failedAt' },
};

// The one way a delivery's status changes: an update that only matches the status the caller saw, so two
// staff (or a stale page) can't both win, a delivery_events row for every change, an audit row with the
// statuses only for staff, and the emails, all in the caller's transaction.
export async function changeDeliveryStatus(
  tx: Tx,
  deps: { outbox: OutboxService },
  input: { deliveryId: string; from: DeliveryStatus; action: DeliveryAction; actorUserId: string | null; data?: Prisma.DeliveryUncheckedUpdateManyInput; note?: string | null; payload?: Prisma.InputJsonObject },
) {
  const rule = actions[input.action];
  const now = new Date();
  if (!rule.from.includes(input.from)) throw new ConflictException(STALE_DELIVERY);
  const { count } = await tx.delivery.updateMany({
    where: { id: input.deliveryId, status: input.from },
    data: { ...input.data, status: rule.to, ...(rule.at ? { [rule.at]: now } : {}) },
  });
  if (count === 0) throw new ConflictException(STALE_DELIVERY);
  const staff = input.actorUserId !== null;
  await tx.deliveryEvent.create({
    data: { deliveryId: input.deliveryId, kind: staff ? 'staff_action' : 'job', fromStatus: input.from, toStatus: rule.to, actorUserId: input.actorUserId, note: input.note ?? null, payload: input.payload },
  });
  if (staff) {
    await writeAuditLog(tx, {
      actorUserId: input.actorUserId!,
      action: `delivery.${input.action}`,
      entityType: 'delivery',
      entityId: input.deliveryId,
      changes: { status: { from: input.from, to: rule.to } },
      reason: input.note ?? null,
    });
  }
  const delivery = await tx.delivery.findUniqueOrThrow({ where: { id: input.deliveryId } });
  // Staff who send it back to booking themselves need no alert (01 §3.4). A new staff_maxim delivery is to book;
  // anything else is a courier that couldn't finish (03 §8.2).
  if (input.action === 'hand_to_staff' && !staff) {
    const toBook = delivery.provider === 'staff_maxim' && input.from === 'pending';
    await queueStaffAlert(tx, deps.outbox, {
      reason: toBook ? 'to_book' : 'needs_staff',
      marketOrderId: delivery.marketOrderId,
      deliveryId: delivery.id,
      detail: toBook ? (delivery.lastError ?? 'Book it in the Maxim app.') : `${delivery.lastError ?? 'The courier handed it to staff.'} Book it by hand in Maxim, or close it as failed.`,
    });
  }
  if (input.action === 'deliver') await changeMarketOrderStatus(tx, deps, { marketOrderId: delivery.marketOrderId, from: 'paid', action: 'complete', actorUserId: input.actorUserId, now });
  if (input.action === 'assign_rider' || input.action === 'pick_up') await queueRiderEmails(tx, deps.outbox, delivery);
}

// "Your rider", "Rider for ORD-0042" and "MKT-0007 is on the way" (02 §5): the shopper once, each booth still paid once.
// No phone number or address in a payload (01 §7): the order page has Call rider.
async function queueRiderEmails(tx: Tx, outbox: OutboxService, delivery: Prisma.DeliveryGetPayload<object>) {
  const mo = await tx.marketOrder.findUniqueOrThrow({
    where: { id: delivery.marketOrderId },
    include: { event: true, consumer: true, orders: { where: { status: 'paid' }, include: { vendorProfile: { include: { user: true } } }, orderBy: { number: 'asc' } } },
  });
  const config = appConfig();
  const base = { eventName: mo.event.name, supportEmail: config.supportEmail, riderName: delivery.riderName, vehiclePlate: delivery.vehiclePlate };
  const consumer = {
    userId: mo.consumer.id,
    toEmail: mo.consumer.email,
    payload: { ...base, audience: 'consumer', orderNumber: marketOrderNumber(mo.number), shopName: shopList(mo.orders.map((o) => o.vendorProfile.shopName)), slotLabel: null, name: mo.consumer.fullName, url: `${config.webUrl}/orders/${mo.id}` },
    relatedEntityType: 'market_order',
    relatedEntityId: mo.id,
  };
  if (delivery.status === 'rider_assigned') {
    await outbox.queue(tx, { ...consumer, type: 'delivery_rider_assigned' });
    for (const o of mo.orders) {
      await outbox.queue(tx, {
        userId: o.vendorProfile.user.id,
        toEmail: o.vendorProfile.user.email,
        type: 'delivery_rider_assigned',
        payload: {
          ...base,
          audience: 'vendor',
          orderNumber: orderNumber(o.number),
          shopName: o.vendorProfile.shopName,
          slotLabel: (o.pickupSnapshot as { slotLabel?: string } | null)?.slotLabel ?? null,
          name: o.vendorProfile.user.fullName,
          url: `${config.webUrl}/vendor/orders/${o.id}`,
        },
        relatedEntityType: 'order',
        relatedEntityId: o.id,
      });
    }
  } else {
    await outbox.queue(tx, { ...consumer, type: 'delivery_picked_up' });
  }
}
