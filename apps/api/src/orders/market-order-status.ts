import { ConflictException } from '@nestjs/common';
import { formatPeso, formatTime, manilaParts, marketOrderNumber, orderDeclineReasonLabels, paymentMethodLabel } from '@creavent/shared';
import { writeAuditLog } from '../audit/audit-log.js';
import { appConfig } from '../config.js';
import { changeDeliveryStatus } from '../deliveries/delivery-status.js';
import { Prisma, type DeliveryProvider, type MarketOrderStatus, type OrderCanceledBy, type OrderRefundKind } from '../generated/prisma/client.js';
import { BOOK_DELIVERY_QUEUE } from '../notifications/boss.service.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import type { Tx } from '../prisma/prisma.service.js';
import { changeOrderStatus } from './order-status.js';

// The market order's status changes (docs/event-shop/05-multi-booth-basket.md §5): what a basket's booths share.
// Booth orders change through changeOrderStatus, which locks the market order first and then settles it here.
export type MarketOrderAction = 'open_payment' | 'unfulfill' | 'cancel' | 'pay' | 'expire_payment' | 'complete' | 'fail';
type Deps = { outbox: OutboxService };

const STALE = 'This order changed meanwhile. Refresh and try again.';

const actions: Record<MarketOrderAction, { from: MarketOrderStatus[]; to: MarketOrderStatus; at: 'paymentOpenedAt' | 'unfulfilledAt' | 'canceledAt' | 'paidAt' | 'paymentExpiredAt' | 'completedAt' | 'failedAt'; refusal: string }> = {
  open_payment: { from: ['waiting'], to: 'awaiting_payment', at: 'paymentOpenedAt', refusal: STALE },
  unfulfill: { from: ['waiting', 'awaiting_payment'], to: 'unfulfilled', at: 'unfulfilledAt', refusal: STALE },
  cancel: { from: ['waiting', 'awaiting_payment'], to: 'canceled', at: 'canceledAt', refusal: 'This order can no longer be canceled' },
  pay: { from: ['awaiting_payment'], to: 'paid', at: 'paidAt', refusal: STALE },
  expire_payment: { from: ['awaiting_payment'], to: 'payment_expired', at: 'paymentExpiredAt', refusal: STALE },
  complete: { from: ['paid'], to: 'completed', at: 'completedAt', refusal: STALE },
  fail: { from: ['paid'], to: 'failed', at: 'failedAt', refusal: STALE },
};

// Every change to a market order or one of its booth orders takes this lock first, so two vendors answering at once
// are taken one after the other and the last answer opens payment exactly once (05 §5.1).
export async function lockMarketOrder(tx: Tx, marketOrderId: string) {
  await tx.$queryRaw`SELECT 1 FROM "market_orders" WHERE "id" = ${marketOrderId}::uuid FOR UPDATE`;
}

const loadMarketOrder = (tx: Tx, id: string) =>
  tx.marketOrder.findUniqueOrThrow({
    where: { id },
    include: { orders: { include: { items: true, vendorProfile: { include: { user: true } } }, orderBy: { number: 'asc' } }, payment: { include: { refunds: true } }, event: true, consumer: true, deliveries: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });
type Loaded = Awaited<ReturnType<typeof loadMarketOrder>>;

const sum = (values: Prisma.Decimal[]) => values.reduce((a, b) => a.add(b), new Prisma.Decimal(0));
// What the shopper pays before payment: the accepted booths plus the one delivery fee (05 §4.2).
const amountOf = (mo: Loaded) => sum(mo.orders.filter((o) => o.status === 'accepted').map((o) => o.subtotal)).add(mo.deliveryFee);

// The one move a booth's change calls for, if any (05 §5.2). Called by changeOrderStatus with the lock held.
export async function settleMarketOrder(tx: Tx, deps: Deps, marketOrderId: string, now: Date) {
  const mo = await loadMarketOrder(tx, marketOrderId);
  const has = (status: string) => mo.orders.some((o) => o.status === status);
  // No booth left to pay for: canceled when every booth was canceled (by its vendor or the system), the last cancel's
  // reason with it; unfulfilled when a booth declined or let the time run out.
  const end = (from: MarketOrderStatus) => {
    if (!mo.orders.every((o) => o.status === 'canceled')) return changeMarketOrderStatus(tx, deps, { marketOrderId, from, action: 'unfulfill', actorUserId: null, now });
    const last = [...mo.orders].sort((a, b) => b.canceledAt!.getTime() - a.canceledAt!.getTime())[0]!;
    return changeMarketOrderStatus(tx, deps, { marketOrderId, from, action: 'cancel', actorUserId: null, canceledBy: last.canceledBy!, reason: last.cancelReason, now });
  };
  if (mo.status === 'waiting') {
    if (has('placed')) return;
    if (has('accepted')) return changeMarketOrderStatus(tx, deps, { marketOrderId, from: 'waiting', action: 'open_payment', actorUserId: null, now });
    return end('waiting');
  }
  if (mo.status === 'awaiting_payment') {
    if (!has('accepted')) return end('awaiting_payment');
    // A booth dropped out before payment: the amount follows, while no checkout can be paid (the caller ended it, 05 §4.4).
    await tx.orderPayment.updateMany({ where: { marketOrderId, status: { in: ['pending', 'failed'] } }, data: { amount: amountOf(mo) } });
    return;
  }
  if (mo.status === 'paid' && !has('paid')) {
    await changeMarketOrderStatus(tx, deps, { marketOrderId, from: 'paid', action: 'fail', actorUserId: null, reason: 'None of the booths could hand over their items', now });
  }
}

export async function changeMarketOrderStatus(
  tx: Tx,
  deps: Deps,
  input: { marketOrderId: string; from: MarketOrderStatus; action: MarketOrderAction; actorUserId: string | null; canceledBy?: OrderCanceledBy; reason?: string | null; now?: Date },
) {
  const rule = actions[input.action];
  const now = input.now ?? new Date();
  if (!rule.from.includes(input.from)) throw new ConflictException(rule.refusal);
  await lockMarketOrder(tx, input.marketOrderId);
  const payBy = input.action === 'open_payment' ? new Date(now.getTime() + appConfig().orderPayMinutes * 60_000) : undefined;
  const { count } = await tx.marketOrder.updateMany({
    where: { id: input.marketOrderId, status: input.from },
    data: {
      status: rule.to,
      [rule.at]: now,
      ...(payBy ? { payBy } : {}),
      ...(input.action === 'cancel' ? { canceledBy: input.canceledBy, cancelReason: input.reason ?? null } : {}),
      ...(input.action === 'fail' ? { failReason: input.reason ?? null } : {}),
    },
  });
  if (count === 0) throw new ConflictException(rule.refusal);
  if (input.actorUserId) {
    await writeAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: `market_order.${input.action}`,
      entityType: 'market_order',
      entityId: input.marketOrderId,
      changes: { status: { from: input.from, to: rule.to } },
      reason: input.reason ?? null,
    });
  }
  const booth = (orderId: string, from: Parameters<typeof changeOrderStatus>[2]['from'], action: Parameters<typeof changeOrderStatus>[2]['action'], extra: Partial<Parameters<typeof changeOrderStatus>[2]> = {}) =>
    changeOrderStatus(tx, deps, { orderId, from, action, actorUserId: input.actorUserId, now, settle: false, ...extra });
  let mo = await loadMarketOrder(tx, input.marketOrderId);

  if (input.action === 'open_payment') {
    await tx.orderPayment.create({ data: { marketOrderId: mo.id, amount: amountOf(mo), currency: mo.currency } });
  }
  if (input.action === 'cancel') {
    for (const o of mo.orders.filter((o) => o.status === 'placed' || o.status === 'accepted')) {
      await booth(o.id, o.status, 'cancel', { canceledBy: input.canceledBy, reason: input.reason });
    }
  }
  if (input.action === 'cancel' || input.action === 'expire_payment' || input.action === 'unfulfill') {
    // The caller has already ended the checkout at Maya (or there is none); a payment Maya confirms later is a late
    // payment (00 §4).
    await tx.orderPayment.updateMany({ where: { marketOrderId: mo.id, status: { in: ['pending', 'failed'] } }, data: { status: 'expired', expiredAt: now } });
  }
  if (input.action === 'pay' || input.action === 'expire_payment') {
    for (const o of mo.orders.filter((o) => o.status === 'accepted')) await booth(o.id, 'accepted', input.action);
  }
  if (input.action === 'complete') {
    for (const o of mo.orders.filter((o) => o.status === 'paid')) await booth(o.id, 'paid', 'complete');
  }
  if (input.action === 'fail') {
    const stillPaid = mo.orders.filter((o) => o.status === 'paid');
    for (const o of stillPaid) await booth(o.id, 'paid', 'fail', { reason: input.reason, refund: false });
    // What is still paid and not refunded yet: the booths that hadn't failed, and the delivery fee (05 §5.4).
    const amount = sum(stillPaid.map((o) => o.subtotal)).add(mo.deliveryFee);
    await createRefund(tx, { paymentId: mo.payment!.id, orderId: null, kind: 'delivery_failed', amount, reason: input.reason ?? 'The delivery failed' });
    await endDelivery(tx, deps, mo, input.actorUserId);
  }
  mo = await loadMarketOrder(tx, input.marketOrderId);
  await queueMarketEmails(tx, deps.outbox, mo, input.action, input.canceledBy);
  // A paid market order always has one delivery, for every booth (01 §3.2, 05 §8.1): staff_maxim waits for staff to
  // book it in Maxim; an automated provider (the test courier) gets a book-delivery job in this transaction.
  if (input.action === 'pay') {
    const provider = appConfig().deliveryProvider as DeliveryProvider;
    const delivery = await tx.delivery.create({
      data: { marketOrderId: mo.id, provider, quoteAmount: mo.deliveryFee, events: { create: { kind: 'job', toStatus: 'pending', note: 'Created on payment' } } },
    });
    if (provider === 'staff_maxim') await changeDeliveryStatus(tx, deps, { deliveryId: delivery.id, from: 'pending', action: 'hand_to_staff', actorUserId: null });
    else await deps.outbox.sendJob(tx, BOOK_DELIVERY_QUEUE, { deliveryId: delivery.id }, { singletonKey: delivery.id });
  }
}

// Every booth failed before pickup: the delivery stops. One not yet booked with a courier is canceled here; one the
// courier booked goes to staff, who cancel it with the courier (a provider call can't run in this transaction).
async function endDelivery(tx: Tx, deps: Deps, mo: Loaded, actorUserId: string | null) {
  const d = mo.deliveries[0];
  if (!d || !['pending', 'booking', 'booked', 'rider_assigned', 'needs_staff'].includes(d.status)) return;
  const note = 'Every booth failed before pickup';
  if (d.externalRef && d.provider !== 'staff_maxim') {
    if (d.status !== 'needs_staff') await changeDeliveryStatus(tx, deps, { deliveryId: d.id, from: d.status, action: 'hand_to_staff', actorUserId: null, data: { lastError: `${note}. Cancel the booking with the courier.` } });
    return;
  }
  await changeDeliveryStatus(tx, deps, { deliveryId: d.id, from: d.status, action: 'cancel', actorUserId, note });
}

// A refund owed to the shopper (05 §4.5): never more than what is left of the payment.
export async function createRefund(tx: Tx, input: { paymentId: string; orderId: string | null; kind: OrderRefundKind; amount: Prisma.Decimal; reason: string }) {
  const payment = await tx.orderPayment.findUniqueOrThrow({ where: { id: input.paymentId }, include: { refunds: true } });
  const left = payment.amount.sub(sum(payment.refunds.map((r) => r.amount)));
  const amount = Prisma.Decimal.min(input.amount, left);
  if (amount.lte(0)) return;
  await tx.orderRefund.create({ data: { orderPaymentId: input.paymentId, orderId: input.orderId, kind: input.kind, amount, reason: input.reason } });
}

const clock = (d: Date) => formatTime(manilaParts(d).time);

// "Lola's Ukay, Thrift Tita and Kape't Kahoy": the shops of a market order, for emails worded for one shop.
export function shopList(names: string[]) {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// What each booth answered, for the shopper's one email when payment opens or nobody accepted (05 §8.2).
function answers(mo: Loaded) {
  return mo.orders.map((o) => ({
    shopName: o.vendorProfile.shopName,
    answer:
      o.status === 'accepted'
        ? 'Accepted'
        : o.status === 'declined'
          ? `Declined${o.declineReason ? ` (${orderDeclineReasonLabels[o.declineReason]})` : ''}`
          : o.status === 'expired'
            ? "Didn't answer in time"
            : 'Canceled',
  }));
}

// The shopper's emails for the whole market order. Vendors' emails go per booth, from changeOrderStatus.
async function queueMarketEmails(tx: Tx, outbox: OutboxService, mo: Loaded, action: MarketOrderAction, canceledBy?: OrderCanceledBy) {
  const config = appConfig();
  const shops = mo.orders.map((o) => o.vendorProfile.shopName);
  const send = (type: Parameters<OutboxService['queue']>[1]['type'], payload: Prisma.InputJsonObject) =>
    outbox.queue(tx, {
      userId: mo.consumer.id,
      toEmail: mo.consumer.email,
      type,
      payload: { orderNumber: marketOrderNumber(mo.number), shopName: shopList(shops), eventName: mo.event.name, supportEmail: config.supportEmail, name: mo.consumer.fullName, url: `${config.webUrl}/orders/${mo.id}`, ...payload },
      relatedEntityType: 'market_order',
      relatedEntityId: mo.id,
    });
  const paidBooths = mo.orders.filter((o) => o.paidAt);
  const items = (orders: Loaded['orders']) => orders.flatMap((o) => o.items.map((i) => `${i.nameSnapshot} x ${i.quantity} (${o.vendorProfile.shopName})`));
  if (action === 'open_payment') await send('market_order_payable', { booths: answers(mo), total: formatPeso(Number(mo.payment!.amount)), payBy: clock(mo.payBy!) });
  if (action === 'unfulfill') await send('market_order_unfulfilled', { booths: answers(mo), shopUrl: `${config.webUrl}/events/${mo.event.slug}/shop` });
  if (action === 'cancel' && canceledBy !== 'consumer') {
    await send('order_canceled', { audience: 'consumer', canceledBy: canceledBy ?? 'system', reason: mo.cancelReason, wasAccepted: mo.orders.some((o) => o.acceptedAt), items: items(mo.orders) });
  }
  if (action === 'pay') {
    const subtotal = sum(paidBooths.map((o) => o.subtotal));
    await send('order_paid', {
      audience: 'consumer',
      items: items(paidBooths),
      subtotal: formatPeso(Number(subtotal)),
      deliveryFee: formatPeso(Number(mo.deliveryFee)),
      total: formatPeso(Number(mo.payment!.amount)),
      method: paymentMethodLabel(mo.payment!.method),
      paidAt: mo.paidAt!.toISOString(),
    });
  }
  if (action === 'expire_payment') await send('order_payment_expired', { audience: 'consumer', payBy: clock(mo.payBy!) });
  if (action === 'complete') await send('order_completed', { audience: 'consumer', completedAt: clock(mo.completedAt!) });
  if (action === 'fail') await send('order_failed', { audience: 'consumer', reason: `${mo.failReason ?? 'The delivery failed'}. Everything you paid will be refunded.` });
}
