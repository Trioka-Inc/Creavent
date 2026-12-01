import { ConflictException, Logger } from '@nestjs/common';
import { formatPeso, formatTime, manilaParts, orderDeclineReasonForConsumer, orderNumber, paymentMethodLabel } from '@creavent/shared';
import { writeAuditLog } from '../audit/audit-log.js';
import { appConfig } from '../config.js';
import { changeDeliveryStatus } from '../deliveries/delivery-status.js';
import type { DeliveryProvider, OrderCanceledBy, OrderStatus, Prisma } from '../generated/prisma/client.js';
import { BOOK_DELIVERY_QUEUE } from '../notifications/boss.service.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import type { Tx } from '../prisma/prisma.service.js';

// The order status changes (docs/event-shop/01-data-and-api.md §3.2): the
// vendor's answer, expiry at accept_by, cancels, paying (B5), and the end of
// its delivery (B6): completed when delivered, failed when staff close it.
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

// The one way an order's status changes: checks the rule, writes the status
// with the action's time and fields in an update that only matches the
// expected status (so the vendor and the expiry job can't both win), writes
// the audit row for a person, and queues the emails, all in the caller's
// transaction. Accept and decline also only match before accept_by.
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
  },
) {
  const rule = actions[input.action];
  const now = input.now ?? new Date();
  const answering = input.action === 'accept' || input.action === 'decline';
  // A waiting order can only be answered or canceled before accept_by; after it, it is an expiry (H3).
  const beforeAcceptBy = answering || (input.action === 'cancel' && input.from === 'placed');
  // The vendor's held accept can land after the customer canceled (02 P6).
  if (!rule.from.includes(input.from)) throw new ConflictException(answering && input.from === 'canceled' ? 'This order was just canceled.' : rule.refusal);
  // Staff close an order as failed once its delivery has ended without arriving (00 §4).
  if (input.action === 'fail' && (await tx.delivery.count({ where: { orderId: input.orderId, status: { notIn: ['canceled', 'failed'] } } }))) {
    throw new ConflictException('Cancel or finish the delivery first');
  }
  const { count } = await tx.order.updateMany({
    where: { id: input.orderId, status: input.from, ...(beforeAcceptBy ? { acceptBy: { gt: now } } : {}) },
    data: {
      ...input.data,
      status: rule.to,
      [rule.at]: now,
      ...(input.action === 'cancel' ? { canceledBy: input.canceledBy, cancelReason: input.reason ?? null } : {}),
      ...(input.action === 'fail' ? { failReason: input.reason } : {}),
      ...(input.action === 'accept' ? { payBy: new Date(now.getTime() + appConfig().orderPayMinutes * 60_000) } : {}),
    },
  });
  if (count === 0) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
    if (input.action === 'cancel') {
      // Too late to cancel a waiting order: record the expiry the job would.
      if (order.status === 'placed' && order.acceptBy <= now) return changeOrderStatus(tx, deps, { orderId: input.orderId, from: 'placed', action: 'expire', actorUserId: null, now });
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
  // The order's one payment record starts with the acceptance, for its total (01 §2.9, §3.3).
  if (input.action === 'accept') {
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, select: { total: true, currency: true } });
    await tx.orderPayment.create({ data: { orderId: input.orderId, amount: order.total, currency: order.currency } });
  }
  // A canceled or unpaid order's payment ends with it. The caller has already ended the checkout at Maya
  // (or there is none); a payment Maya confirms later is a late payment (00 §4).
  if (input.action === 'cancel' || input.action === 'expire_payment') {
    await tx.orderPayment.updateMany({ where: { orderId: input.orderId, status: { in: ['pending', 'failed'] } }, data: { status: 'expired', expiredAt: now } });
  }
  await queueEmails(tx, deps.outbox, input.orderId, input.action, input.from);
  // A paid order always has a delivery (01 §3.2, 03 §3.3), with DELIVERY_PROVIDER: staff_maxim waits for staff to
  // book it in Maxim; an automated provider (the test courier) gets a book-delivery job in this transaction.
  if (input.action === 'pay') {
    const provider = appConfig().deliveryProvider as DeliveryProvider;
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, select: { deliveryFee: true } });
    const delivery = await tx.delivery.create({
      data: { orderId: input.orderId, provider, quoteAmount: order.deliveryFee, events: { create: { kind: 'job', toStatus: 'pending', note: 'Created on payment' } } },
    });
    if (provider === 'staff_maxim') await changeDeliveryStatus(tx, deps, { deliveryId: delivery.id, from: 'pending', action: 'hand_to_staff', actorUserId: null });
    else await deps.outbox.sendJob(tx, BOOK_DELIVERY_QUEUE, { deliveryId: delivery.id }, { singletonKey: delivery.id });
  }
}

// Cancels the event's, the vendor's or the slot's placed and accepted orders
// when the market can't take them anymore (00 §4: hidden or canceled event,
// suspended vendor; 04 §5 Q23: the slot ended). Paid orders are left for staff.
// The admin or organizer whose action caused it is the audit actor.
export async function cancelOpenOrders(tx: Tx, outbox: OutboxService, where: Prisma.OrderWhereInput, reason: string, actorUserId: string | null) {
  const open = await tx.order.findMany({ where: { ...where, status: { in: ['placed', 'accepted'] } }, select: { id: true, status: true } });
  for (const order of open) {
    await changeOrderStatus(tx, { outbox }, { orderId: order.id, from: order.status, action: 'cancel', actorUserId, canceledBy: 'system', reason });
  }
}

const clock = (d: Date) => formatTime(manilaParts(d).time);

async function queueEmails(tx: Tx, outbox: OutboxService, orderId: string, action: OrderAction, from: OrderStatus) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true, event: true, consumer: true, vendorProfile: { include: { user: true } } },
  });
  const config = appConfig();
  const consumer = { userId: order.consumer.id, toEmail: order.consumer.email, name: order.consumer.fullName, url: `${config.webUrl}/orders/${order.id}` };
  const vendor = { userId: order.vendorProfile.user.id, toEmail: order.vendorProfile.user.email, name: order.vendorProfile.user.fullName, url: `${config.webUrl}/vendor/orders/${order.id}` };
  const base = { orderNumber: orderNumber(order.number), shopName: order.vendorProfile.shopName, eventName: order.event.name, supportEmail: config.supportEmail };
  const items = order.items.map((i) => `${i.nameSnapshot} x ${i.quantity}`);
  const send = (to: typeof consumer, type: Parameters<OutboxService['queue']>[1]['type'], payload: Prisma.InputJsonObject) =>
    outbox.queue(tx, { userId: to.userId, toEmail: to.toEmail, type, payload: { ...base, name: to.name, url: to.url, ...payload }, relatedEntityType: 'order', relatedEntityId: order.id });

  if (action === 'accept') await send(consumer, 'order_accepted', { total: formatPeso(Number(order.total)), payBy: clock(order.payBy!) });
  if (action === 'decline') {
    await send(consumer, 'order_declined', { reasonLabel: orderDeclineReasonForConsumer[order.declineReason!], note: order.declineNote, shopUrl: `${config.webUrl}/events/${order.event.slug}/shop/${order.vendorProfile.slug}` });
  }
  if (action === 'expire') {
    for (const [to, audience] of [[consumer, 'consumer'], [vendor, 'vendor']] as const) await send(to, 'order_expired', { audience, acceptBy: clock(order.acceptBy) });
  }
  if (action === 'cancel') {
    const by = order.canceledBy!;
    const sides = by === 'consumer' ? [[vendor, 'vendor'] as const] : by === 'vendor' ? [[consumer, 'consumer'] as const] : ([[consumer, 'consumer'], [vendor, 'vendor']] as const);
    for (const [to, audience] of sides) await send(to, 'order_canceled', { audience, canceledBy: by, reason: order.cancelReason, wasAccepted: from === 'accepted', items });
  }
  if (action === 'pay') {
    const payment = await tx.orderPayment.findUniqueOrThrow({ where: { orderId } });
    await send(consumer, 'order_paid', {
      audience: 'consumer',
      items,
      subtotal: formatPeso(Number(order.subtotal)),
      deliveryFee: formatPeso(Number(order.deliveryFee)),
      total: formatPeso(Number(order.total)),
      method: paymentMethodLabel(payment.method),
      paidAt: order.paidAt!.toISOString(),
    });
    await send(vendor, 'order_paid', { audience: 'vendor', items, slotLabel: (order.pickupSnapshot as { slotLabel?: string } | null)?.slotLabel ?? null, vendorAmount: formatPeso(Number(order.subtotal.sub(order.commissionAmount))) });
  }
  if (action === 'expire_payment') {
    for (const [to, audience] of [[consumer, 'consumer'], [vendor, 'vendor']] as const) await send(to, 'order_payment_expired', { audience, payBy: clock(order.payBy!) });
  }
  if (action === 'complete') {
    await send(consumer, 'order_completed', { audience: 'consumer', completedAt: clock(order.completedAt!) });
    await send(vendor, 'order_completed', {
      audience: 'vendor',
      completedAt: clock(order.completedAt!),
      subtotal: formatPeso(Number(order.subtotal)),
      commission: formatPeso(Number(order.commissionAmount)),
      vendorAmount: formatPeso(Number(order.subtotal.sub(order.commissionAmount))),
    });
  }
  if (action === 'fail') {
    for (const [to, audience] of [[consumer, 'consumer'], [vendor, 'vendor']] as const) await send(to, 'order_failed', { audience, reason: order.failReason });
  }
}

// One email to staff (STAFF_ALERT_EMAILS, or every admin when it is empty, 00 §4) about an order that needs
// a person: a delivery to book in Maxim, a payment after time ran out, or an amount that doesn't match
// (01 §7, 02 §5).
export async function queueStaffAlert(tx: Tx, outbox: OutboxService, input: { reason: 'to_book' | 'needs_staff' | 'late_payment' | 'payment_problem'; orderId: string; detail: string; deliveryId?: string }) {
  const config = appConfig();
  const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, include: { vendorProfile: true, event: true } });
  const to = config.staffAlertEmails.length
    ? config.staffAlertEmails.map((toEmail) => ({ id: undefined, email: toEmail }))
    : await tx.user.findMany({ where: { isAdmin: true, deletedAt: null }, select: { id: true, email: true } });
  if (to.length === 0) new Logger('Payments').error(`No one to alert about ${orderNumber(order.number)} (${input.reason}): set STAFF_ALERT_EMAILS or add an admin`);
  for (const staff of to) {
    await outbox.queue(tx, {
      userId: staff.id,
      toEmail: staff.email,
      type: 'staff_alert',
      // shortcut: payment alerts link to the admin home until the all-orders pages (deferred) exist.
      payload: {
        reason: input.reason,
        orderNumbers: [orderNumber(order.number)],
        shopName: order.vendorProfile.shopName,
        eventName: order.event.name,
        slotLabel: (order.pickupSnapshot as { slotLabel?: string } | null)?.slotLabel ?? null,
        paidAt: order.paidAt && clock(order.paidAt),
        detail: input.detail,
        url: `${config.webUrl}/admin${input.deliveryId ? `/deliveries/${input.deliveryId}` : ''}`,
        supportEmail: config.supportEmail,
      },
      relatedEntityType: 'order',
      relatedEntityId: order.id,
    });
  }
}

// What the vendor's "New order" and the consumer's "Order placed" emails say (02 §5).
export async function queuePlacedEmails(tx: Tx, outbox: OutboxService, orderId: string) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, event: true, consumer: true, vendorProfile: { include: { user: true } } } });
  const config = appConfig();
  const dropoff = order.dropoffSnapshot as { barangay?: string } | null;
  const base = {
    orderNumber: orderNumber(order.number),
    shopName: order.vendorProfile.shopName,
    eventName: order.event.name,
    items: order.items.map((i) => `${i.nameSnapshot} x ${i.quantity}`),
    subtotal: formatPeso(Number(order.subtotal)),
    acceptBy: clock(order.acceptBy),
    acceptMinutes: config.orderAcceptMinutes,
    supportEmail: config.supportEmail,
  };
  const related = { relatedEntityType: 'order', relatedEntityId: order.id };
  await outbox.queue(tx, {
    userId: order.vendorProfile.user.id,
    toEmail: order.vendorProfile.user.email,
    type: 'order_placed',
    payload: { ...base, audience: 'vendor', name: order.vendorProfile.user.fullName, dropoffBarangay: dropoff?.barangay ?? null, url: `${config.webUrl}/vendor/orders/${order.id}` },
    ...related,
  });
  await outbox.queue(tx, {
    userId: order.consumer.id,
    toEmail: order.consumer.email,
    type: 'order_placed',
    payload: { ...base, audience: 'consumer', name: order.consumer.fullName, total: formatPeso(Number(order.total)), url: `${config.webUrl}/orders/${order.id}` },
    ...related,
  });
}
