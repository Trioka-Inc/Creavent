import { ConflictException, Logger } from '@nestjs/common';
import { formatPeso, formatTime, manilaParts, marketOrderNumber, orderNumber } from '@creavent/shared';
import { writeAuditLog } from '../audit/audit-log.js';
import { appConfig } from '../config.js';
import { Prisma, type OrderCanceledBy, type OrderStatus } from '../generated/prisma/client.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import type { Tx } from '../prisma/prisma.service.js';
import { createRefund, lockMarketOrder, settleMarketOrder, shopList } from './market-order-status.js';

// The booth order status changes (docs/event-shop/01-data-and-api.md §3.2, 05 §5.3): the
// vendor's answer, expiry at accept_by, cancels, paying (B5), and the end of
// its delivery (B6): completed when delivered, failed when it can't be handed
// over or staff close it. Paying, payment expiry and completion run from the
// market order (market-order-status.ts) for every booth at once.
export type OrderAction = 'accept' | 'decline' | 'expire' | 'cancel' | 'pay' | 'expire_payment' | 'complete' | 'fail';

const STALE = 'This order changed meanwhile. Refresh and try again.';

const actions: Record<OrderAction, { from: OrderStatus[]; to: OrderStatus; at: 'acceptedAt' | 'declinedAt' | 'expiredAt' | 'canceledAt' | 'paidAt' | 'paymentExpiredAt' | 'completedAt' | 'failedAt'; refusal: string }> = {
  accept: { from: ['placed'], to: 'accepted', at: 'acceptedAt', refusal: 'This order was already answered' },
  decline: { from: ['placed'], to: 'declined', at: 'declinedAt', refusal: 'This order was already answered' },
  expire: { from: ['placed'], to: 'expired', at: 'expiredAt', refusal: STALE },
  cancel: { from: ['placed', 'accepted'], to: 'canceled', at: 'canceledAt', refusal: 'This order can no longer be canceled' },
  pay: { from: ['accepted'], to: 'paid', at: 'paidAt', refusal: STALE },
  expire_payment: { from: ['accepted'], to: 'payment_expired', at: 'paymentExpiredAt', refusal: STALE },
  complete: { from: ['paid'], to: 'completed', at: 'completedAt', refusal: STALE },
  fail: { from: ['paid'], to: 'failed', at: 'failedAt', refusal: STALE },
};

export const TIMES_UP = "Time's up for this order.";

// The one way a booth order's status changes: locks its market order, checks
// the rule, writes the status with the action's time and fields in an update
// that only matches the expected status (so the vendor and the expiry job
// can't both win), writes the audit row for a person, queues the vendor's
// emails, and settles the market order (05 §5.2), all in the caller's
// transaction. Accept and decline also only match before accept_by.
// `settle: false` is for the market order's own changes, which move every
// booth themselves. A booth's fail refunds its goods unless `refund: false`.
export async function changeOrderStatus(
  tx: Tx,
  deps: { outbox: OutboxService },
  input: {
    orderId: string;
    from: OrderStatus;
    action: OrderAction;
    actorUserId: string | null;
    data?: Prisma.OrderUncheckedUpdateManyInput;
    reason?: string | null;
    canceledBy?: OrderCanceledBy;
    now?: Date;
    settle?: boolean;
    refund?: boolean;
  },
): Promise<void> {
  const rule = actions[input.action];
  const now = input.now ?? new Date();
  const { marketOrderId } = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, select: { marketOrderId: true } });
  await lockMarketOrder(tx, marketOrderId);
  const answering = input.action === 'accept' || input.action === 'decline';
  // A waiting order can only be answered or canceled before accept_by; after it, it is an expiry (H3).
  const beforeAcceptBy = answering || (input.action === 'cancel' && input.from === 'placed');
  // The vendor's held accept can land after the customer canceled (02 P6).
  if (!rule.from.includes(input.from)) throw new ConflictException(answering && input.from === 'canceled' ? 'This order was just canceled.' : rule.refusal);
  const { count } = await tx.order.updateMany({
    where: { id: input.orderId, status: input.from, ...(beforeAcceptBy ? { acceptBy: { gt: now } } : {}) },
    data: {
      ...input.data,
      status: rule.to,
      [rule.at]: now,
      ...(input.action === 'cancel' ? { canceledBy: input.canceledBy, cancelReason: input.reason ?? null } : {}),
      ...(input.action === 'fail' ? { failReason: input.reason } : {}),
    },
  });
  if (count === 0) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
    if (input.action === 'cancel') {
      // Too late to cancel a waiting order: record the expiry the job would.
      if (order.status === 'placed' && order.acceptBy <= now) return changeOrderStatus(tx, deps, { orderId: input.orderId, from: 'placed', action: 'expire', actorUserId: null, now, settle: input.settle });
      // An accept landed since the caller read the order: cancel from where it is now.
      if (order.status !== input.from && rule.from.includes(order.status)) return changeOrderStatus(tx, deps, { ...input, from: order.status, now });
    }
    throw new ConflictException(answering && order.status === 'placed' && order.acceptBy <= now ? TIMES_UP : answering && order.status === 'canceled' ? 'This order was just canceled.' : rule.refusal);
  }
  if (input.actorUserId) {
    await writeAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: `order.${input.action}`,
      entityType: 'order',
      entityId: input.orderId,
      changes: { status: { from: input.from, to: rule.to } },
      reason: input.reason ?? null,
    });
  }
  // The booth's goods go back to the shopper when it can't hand them over after payment (05 §5.3).
  if (input.action === 'fail' && input.refund !== false) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, include: { marketOrder: { include: { payment: true } } } });
    if (order.marketOrder.payment) {
      await createRefund(tx, { paymentId: order.marketOrder.payment.id, orderId: order.id, kind: 'booth_failed', amount: order.subtotal, reason: input.reason ?? 'The booth could not hand over the items' });
    }
  }
  await queueEmails(tx, deps.outbox, input.orderId, input.action, input.from, input.settle !== false);
  if (input.settle !== false) await settleMarketOrder(tx, deps, marketOrderId, now);
}

// A paid booth order that can't be handed over, by its vendor or by staff (05 §5.3): refused once the rider has the
// goods. Its goods are refunded; the delivery carries on for the other booths, or stops if none is left.
export async function failPaidBooth(tx: Tx, outbox: OutboxService, orderId: string, actorUserId: string, reason: string) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { marketOrder: { include: { deliveries: { orderBy: { createdAt: 'desc' }, take: 1 } } } } });
  const delivery = order.marketOrder.deliveries[0];
  if (order.status === 'paid' && delivery && (delivery.pickedUpAt || delivery.status === 'delivered')) throw new ConflictException('The rider already has this order');
  await changeOrderStatus(tx, { outbox }, { orderId, from: order.status, action: 'fail', actorUserId, reason });
}

// Cancels the event's, the vendor's or the slot's placed and accepted orders
// when the market can't take them anymore (00 §4: hidden or canceled event,
// suspended vendor; 04 §5 Q23: the slot ended). Paid orders are left for staff.
// The admin or organizer whose action caused it is the audit actor. Each booth
// order is canceled on its own and its market order settled (05 §5.4), so the
// shopper still pays for the other booths.
export async function cancelOpenOrders(tx: Tx, outbox: OutboxService, where: Prisma.OrderWhereInput, reason: string, actorUserId: string | null) {
  const open = await tx.order.findMany({ where: { ...where, status: { in: ['placed', 'accepted'] } }, select: { id: true } });
  for (const { id } of open) {
    // Read again: an earlier cancel's settle may have moved this one with its market order.
    const order = await tx.order.findUniqueOrThrow({ where: { id }, select: { status: true } });
    if (order.status !== 'placed' && order.status !== 'accepted') continue;
    await changeOrderStatus(tx, { outbox }, { orderId: id, from: order.status, action: 'cancel', actorUserId, canceledBy: 'system', reason });
  }
}

const clock = (d: Date) => formatTime(manilaParts(d).time);

// The vendor's emails for their booth (02 §5). The shopper's come once per market order (market-order-status.ts), except
// when a vendor, staff or the system drop one booth (`alone`: not part of a whole-order change).
async function queueEmails(tx: Tx, outbox: OutboxService, orderId: string, action: OrderAction, from: OrderStatus, alone: boolean) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true, event: true, consumer: true, vendorProfile: { include: { user: true } }, marketOrder: { include: { orders: true } } },
  });
  const config = appConfig();
  const consumer = { userId: order.consumer.id, toEmail: order.consumer.email, name: order.consumer.fullName, url: `${config.webUrl}/orders/${order.marketOrderId}` };
  const vendor = { userId: order.vendorProfile.user.id, toEmail: order.vendorProfile.user.email, name: order.vendorProfile.user.fullName, url: `${config.webUrl}/vendor/orders/${order.id}` };
  const base = { orderNumber: orderNumber(order.number), shopName: order.vendorProfile.shopName, eventName: order.event.name, supportEmail: config.supportEmail };
  const items = order.items.map((i) => `${i.nameSnapshot} x ${i.quantity}`);
  const send = (to: typeof consumer, type: Parameters<OutboxService['queue']>[1]['type'], payload: Prisma.InputJsonObject) =>
    outbox.queue(tx, { userId: to.userId, toEmail: to.toEmail, type, payload: { ...base, ...(to === consumer ? { orderNumber: marketOrderNumber(order.marketOrder.number) } : {}), name: to.name, url: to.url, ...payload }, relatedEntityType: 'order', relatedEntityId: order.id });

  if (action === 'expire') await send(vendor, 'order_expired', { audience: 'vendor', acceptBy: clock(order.acceptBy) });
  if (action === 'cancel') {
    const by = order.canceledBy!;
    if (by !== 'vendor') await send(vendor, 'order_canceled', { audience: 'vendor', canceledBy: by, reason: order.cancelReason, wasAccepted: from === 'accepted', items });
    // One booth dropped out after payment opened and others are left: the shopper's total changes (05 §5.2). With
    // none left, the market order's own cancel email says it.
    const left = order.marketOrder.orders.filter((o) => o.status === 'accepted');
    if (alone && from === 'accepted' && order.marketOrder.status === 'awaiting_payment' && left.length) {
      const total = left.reduce((a, o) => a.add(o.subtotal), new Prisma.Decimal(0)).add(order.marketOrder.deliveryFee);
      await send(consumer, 'order_canceled', { audience: 'consumer', canceledBy: by, reason: order.cancelReason, wasAccepted: true, items, newTotal: formatPeso(Number(total)) });
    }
  }
  if (action === 'pay') {
    await send(vendor, 'order_paid', {
      audience: 'vendor',
      items,
      slotLabel: (order.pickupSnapshot as { slotLabel?: string } | null)?.slotLabel ?? null,
      vendorAmount: formatPeso(Number(order.subtotal.sub(order.commissionAmount))),
      boothCount: order.marketOrder.orders.length,
    });
  }
  if (action === 'expire_payment') await send(vendor, 'order_payment_expired', { audience: 'vendor', payBy: clock(order.marketOrder.payBy!) });
  if (action === 'complete') {
    await send(vendor, 'order_completed', {
      audience: 'vendor',
      completedAt: clock(order.completedAt!),
      subtotal: formatPeso(Number(order.subtotal)),
      commission: formatPeso(Number(order.commissionAmount)),
      vendorAmount: formatPeso(Number(order.subtotal.sub(order.commissionAmount))),
    });
  }
  if (action === 'fail') {
    await send(vendor, 'order_failed', { audience: 'vendor', reason: order.failReason ?? '' });
    if (alone) await send(consumer, 'order_failed', { audience: 'consumer', reason: order.failReason ?? '', refund: formatPeso(Number(order.subtotal)) });
  }
}

// One email to staff (STAFF_ALERT_EMAILS, or every admin when it is empty, 00 §4) about a market order that needs
// a person: a delivery to book in Maxim, a payment after time ran out, or an amount that doesn't match
// (01 §7, 02 §5).
export async function queueStaffAlert(tx: Tx, outbox: OutboxService, input: { reason: 'to_book' | 'needs_staff' | 'late_payment' | 'payment_problem'; marketOrderId: string; detail: string; deliveryId?: string }) {
  const config = appConfig();
  const mo = await tx.marketOrder.findUniqueOrThrow({ where: { id: input.marketOrderId }, include: { event: true, orders: { include: { vendorProfile: true }, orderBy: { number: 'asc' } } } });
  const to = config.staffAlertEmails.length
    ? config.staffAlertEmails.map((toEmail) => ({ id: undefined, email: toEmail }))
    : await tx.user.findMany({ where: { isAdmin: true, deletedAt: null }, select: { id: true, email: true } });
  if (to.length === 0) new Logger('Payments').error(`No one to alert about ${marketOrderNumber(mo.number)} (${input.reason}): set STAFF_ALERT_EMAILS or add an admin`);
  const booths = mo.orders.filter((o) => input.reason === 'late_payment' || input.reason === 'payment_problem' || o.status === 'paid');
  for (const staff of to) {
    await outbox.queue(tx, {
      userId: staff.id,
      toEmail: staff.email,
      type: 'staff_alert',
      // shortcut: payment alerts link to the admin home until the all-orders pages (deferred) exist.
      payload: {
        reason: input.reason,
        orderNumbers: [marketOrderNumber(mo.number)],
        shopName: shopList(booths.map((o) => o.vendorProfile.shopName)),
        eventName: mo.event.name,
        slotLabel: booths.map((o) => (o.pickupSnapshot as { slotLabel?: string } | null)?.slotLabel).filter(Boolean).join(', ') || null,
        paidAt: mo.paidAt && clock(mo.paidAt),
        detail: input.detail,
        url: `${config.webUrl}/admin${input.deliveryId ? `/deliveries/${input.deliveryId}` : ''}`,
        supportEmail: config.supportEmail,
      },
      relatedEntityType: 'market_order',
      relatedEntityId: mo.id,
    });
  }
}

// What each vendor's "New order" and the shopper's one "Order placed" email say (02 §5, 05 §8.2).
export async function queuePlacedEmails(tx: Tx, outbox: OutboxService, marketOrderId: string) {
  const mo = await tx.marketOrder.findUniqueOrThrow({
    where: { id: marketOrderId },
    include: { event: true, consumer: true, orders: { include: { items: true, vendorProfile: { include: { user: true } } }, orderBy: { number: 'asc' } } },
  });
  const config = appConfig();
  const dropoff = mo.dropoffSnapshot as { barangay?: string } | null;
  const common = { eventName: mo.event.name, acceptBy: clock(mo.acceptBy), acceptMinutes: config.orderAcceptMinutes, supportEmail: config.supportEmail };
  for (const o of mo.orders) {
    await outbox.queue(tx, {
      userId: o.vendorProfile.user.id,
      toEmail: o.vendorProfile.user.email,
      type: 'order_placed',
      payload: {
        ...common,
        audience: 'vendor',
        orderNumber: orderNumber(o.number),
        shopName: o.vendorProfile.shopName,
        items: o.items.map((i) => `${i.nameSnapshot} x ${i.quantity}`),
        subtotal: formatPeso(Number(o.subtotal)),
        name: o.vendorProfile.user.fullName,
        dropoffBarangay: dropoff?.barangay ?? null,
        boothCount: mo.orders.length,
        url: `${config.webUrl}/vendor/orders/${o.id}`,
      },
      relatedEntityType: 'order',
      relatedEntityId: o.id,
    });
  }
  const subtotal = mo.orders.reduce((a, o) => a.add(o.subtotal), new Prisma.Decimal(0));
  await outbox.queue(tx, {
    userId: mo.consumer.id,
    toEmail: mo.consumer.email,
    type: 'order_placed',
    payload: {
      ...common,
      audience: 'consumer',
      orderNumber: marketOrderNumber(mo.number),
      shopName: shopList(mo.orders.map((o) => o.vendorProfile.shopName)),
      items: mo.orders.flatMap((o) => o.items.map((i) => `${i.nameSnapshot} x ${i.quantity} (${o.vendorProfile.shopName})`)),
      subtotal: formatPeso(Number(subtotal)),
      total: formatPeso(Number(subtotal.add(mo.deliveryFee))),
      name: mo.consumer.fullName,
      url: `${config.webUrl}/orders/${mo.id}`,
    },
    relatedEntityType: 'market_order',
    relatedEntityId: mo.id,
  });
}
