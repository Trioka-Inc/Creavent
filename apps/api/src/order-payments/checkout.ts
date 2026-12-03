import { ConflictException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { appConfig } from '../config.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import { changeMarketOrderStatus } from '../orders/market-order-status.js';
import { MAYA_OVER, mayaOutcome, type Maya } from './maya-client.js';
import { applyMayaPayment, type Applied } from './order-payment-status.js';

// Maya Checkout for an order's payment (docs/event-shop/03-payments-and-delivery.md §2). Plain functions,
// so the API (Pay, the consumer's check, cancels) and the worker (the every-minute check, pay_by) share them.
export type Deps = { prisma: PrismaClient; outbox: OutboxService; maya: Maya };

const log = new Logger('Payments');

// Asks Maya for the current checkout and applies the answer (03 §2.4.6). With shared sandbox keys this,
// not the webhook, is the main way we learn a payment's result.
export async function checkPayment(deps: Deps, paymentId: string, now = new Date()): Promise<Applied> {
  const row = await deps.prisma.orderPayment.findUniqueOrThrow({ where: { id: paymentId } });
  if (!row.providerCheckoutId) return 'unchanged';
  const maya = await deps.maya.getPayment(row.providerCheckoutId);
  return deps.prisma.$transaction((tx) => applyMayaPayment(tx, deps.outbox, { paymentId, maya, now }));
}

// The consumer's Pay and Try again (03 §2.3). The current checkout is reused while Maya still takes payment
// on it. A failed, cancelled or expired one is final at Maya, so it is replaced by a new checkout with a new
// reference, once Maya has said so. A checkout held as failed is read again first, so one that went through
// after all is kept, never replaced while Maya holds the money.
export async function startCheckout(deps: Deps, marketOrderId: string, now = new Date()): Promise<{ checkoutUrl: string }> {
  const order = await deps.prisma.marketOrder.findUniqueOrThrow({
    where: { id: marketOrderId },
    include: { payment: true, orders: { where: { status: 'accepted' }, include: { items: { orderBy: { nameSnapshot: 'asc' } } }, orderBy: { number: 'asc' } } },
  });
  let row = order.payment;
  if (order.status !== 'awaiting_payment' || !row || !order.payBy || order.payBy <= now) throw new ConflictException("Time to pay for this order has ended");
  if (row.providerCheckoutId) {
    const applied = await checkPayment(deps, row.id, now);
    row = await deps.prisma.orderPayment.findUniqueOrThrow({ where: { id: row.id } });
    if (applied === 'paid' || row.status === 'paid') throw new ConflictException('Your payment went through. Refresh to see it.');
    const outcome = mayaOutcome(row.providerStatus ?? '');
    if (outcome === 'in_progress' || applied === 'mismatch') throw new ConflictException('Your payment is being confirmed. Wait a moment, then refresh.');
    if (outcome === 'open' && row.checkoutUrl) return { checkoutUrl: row.checkoutUrl };
  }
  if (row.status !== 'pending' && row.status !== 'failed') throw new ConflictException("Time to pay for this order has ended");
  // Before anything is stored: a reference saved without keys could never be looked up, and would hold the order.
  if (!deps.maya.configured) throw new ServiceUnavailableException("Payments aren't set up here yet. Try again later.");

  // A reference with no checkout, set in the last 15 seconds: another tap's create is still at Maya (our
  // timeout is 10 seconds), so this one waits rather than cancel what that one is making.
  if (row.providerReference && !row.providerCheckoutId && row.updatedAt.getTime() > now.getTime() - 15_000) {
    throw new ConflictException('Your payment is already being prepared. Try again in a moment.');
  }
  // A reference with no checkout: an earlier create that may have reached Maya (it has no idempotency key).
  // Whatever it made is cancelled, so no stray checkout stays payable (03 §2.2). Its URL never reached the
  // consumer, so it can't have been paid.
  if (row.providerReference && !row.providerCheckoutId) await cancelStrays(deps, row.providerReference);
  const reference = randomUUID();
  // Compare and set on the attempt we saw, so two taps make one checkout. A failed attempt goes back to
  // pending with the new reference (01 §3.3 `retry`).
  const { count } = await deps.prisma.orderPayment.updateMany({
    where: { id: row.id, status: row.status, providerReference: row.providerReference, providerCheckoutId: row.providerCheckoutId },
    data: { status: 'pending', providerReference: reference, providerCheckoutId: null, checkoutUrl: null, providerStatus: null, failedAt: null },
  });
  if (count === 0) throw new ConflictException('Your payment is already being prepared. Try again in a moment.');

  const web = appConfig().webUrl;
  const back = (outcome: string) => `${web}/orders/${order.id}?payment=${outcome}`;
  const checkout = await deps.maya.createCheckout({
    requestReferenceNumber: reference,
    totalAmount: row.amount.toFixed(2),
    items: [
      // Every accepted booth's lines, then one delivery fee (05 §6.1).
      ...order.orders.flatMap((o) => o.items.map((i) => ({ name: i.nameSnapshot, quantity: i.quantity, amount: i.unitPrice.toFixed(2), totalAmount: i.lineTotal.toFixed(2) }))),
      ...(order.deliveryFee.gt(0) ? [{ name: 'Delivery', quantity: 1, amount: order.deliveryFee.toFixed(2), totalAmount: order.deliveryFee.toFixed(2) }] : []),
    ],
    redirectUrl: { success: back('success'), failure: back('failure'), cancel: back('cancel') },
    // Ids only: other holders of the shared sandbox keys can read our payments (03 §2.2).
    metadata: { orderPaymentId: row.id },
  });
  const stored = await deps.prisma.orderPayment.updateMany({
    where: { id: row.id, status: 'pending', providerReference: reference },
    data: { providerCheckoutId: checkout.checkoutId, checkoutUrl: checkout.redirectUrl, providerStatus: 'PENDING_TOKEN' },
  });
  // The order was canceled or ran out of time while Maya answered: that checkout must not be payable.
  if (stored.count === 0) {
    await deps.maya.cancelPayment(checkout.checkoutId);
    throw new ConflictException("Time to pay for this order has ended");
  }
  return { checkoutUrl: checkout.redirectUrl };
}

async function cancelStrays(deps: Deps, reference: string) {
  for (const p of await deps.maya.findByReference(reference)) {
    if (mayaOutcome(p.status) === 'open') await deps.maya.cancelPayment(p.id);
  }
}

// Ends the current checkout at Maya before a market order awaiting payment, or one of its accepted booths, is canceled or runs out of time, so it can't be
// paid afterwards (03 §2.5). Maya refuses a cancel once the payment is being authenticated or is paid; then
// the payment is read and applied:
// - 'ended': nothing can be paid on it anymore, so the order may end
// - 'paid': Maya confirmed the payment (the webhook may be late), so the order is paid
// - 'in_progress': a payment is under way, so the items stay held and the caller tries again later
export async function endCheckout(deps: Deps, paymentId: string, now = new Date()): Promise<'ended' | 'paid' | 'in_progress'> {
  const row = await deps.prisma.orderPayment.findUniqueOrThrow({ where: { id: paymentId } });
  if (row.status === 'paid') return 'paid';
  // Failed is final at Maya, but read once more, so a payment that went through after all is kept rather
  // than lost (and is a late payment, with its staff alert, if the order has ended).
  if (row.status === 'failed' && row.providerCheckoutId) return (await checkPayment(deps, row.id, now)) === 'paid' ? 'paid' : 'ended';
  // Expired or refunded: ended already.
  if (row.status !== 'pending') return 'ended';
  if (!row.providerCheckoutId) {
    if (row.providerReference) await cancelStrays(deps, row.providerReference);
    return 'ended';
  }
  if ((await deps.maya.cancelPayment(row.providerCheckoutId)) === 'cancelled') {
    await deps.prisma.orderPayment.updateMany({ where: { id: row.id, providerCheckoutId: row.providerCheckoutId }, data: { providerStatus: 'PAYMENT_CANCELLED', checkedAt: now } });
    return 'ended';
  }
  const applied = await checkPayment(deps, row.id, now);
  if (applied === 'paid') return 'paid';
  const after = await deps.prisma.orderPayment.findUniqueOrThrow({ where: { id: row.id } });
  if (after.status === 'paid') return 'paid';
  // Paid at Maya, but not the order's amount or currency: staff were alerted when it was first read, so the
  // order ends rather than hold the items for good.
  if (applied === 'mismatch' || after.providerStatus === 'PAYMENT_SUCCESS') return 'ended';
  return mayaOutcome(after.providerStatus ?? '') === 'over' ? 'ended' : 'in_progress';
}

// The 2 minutes after pay_by in which a payment finished just before it can still arrive (01 §6).
export const PAY_GRACE_MS = 2 * 60_000;

// The every-minute job's payment part (01 §6): asks Maya about open checkouts nobody checked for a minute
// (the consumer may never come back to our page), then ends orders whose time to pay ran out. One order at a
// time; an error is logged and the next run tries again.
export async function runPaymentJobs(deps: Deps, now = new Date()) {
  const open = await deps.prisma.orderPayment.findMany({
    where: { status: 'pending', providerCheckoutId: { not: null }, marketOrder: { status: 'awaiting_payment' }, OR: [{ checkedAt: null }, { checkedAt: { lte: new Date(now.getTime() - 60_000) } }] },
    orderBy: { checkedAt: { sort: 'asc', nulls: 'first' } },
    take: 50,
    select: { id: true },
  });
  let paid = 0;
  for (const { id } of open) {
    try {
      if ((await checkPayment(deps, id, now)) === 'paid') paid += 1;
    } catch (error) {
      log.warn(`Order payment ${id}: check failed: ${message(error)}`);
    }
  }

  // Checkouts still open at Maya after their order ended without Maya being told: a system cancel (event
  // hidden or canceled, vendor suspended), or a Pay that raced a cancel. Cancelled here within a minute; one
  // Maya refuses to cancel is read and applied, so a payment that got through is a late payment (00 §4).
  const strays = await deps.prisma.orderPayment.findMany({
    where: { status: 'expired', providerCheckoutId: { not: null }, NOT: { providerStatus: { in: [...MAYA_OVER, 'PAYMENT_SUCCESS'] } } },
    orderBy: { updatedAt: 'asc' },
    take: 50,
  });
  for (const row of strays) {
    try {
      if ((await deps.maya.cancelPayment(row.providerCheckoutId!)) === 'cancelled') {
        await deps.prisma.orderPayment.updateMany({ where: { id: row.id, providerCheckoutId: row.providerCheckoutId }, data: { providerStatus: 'PAYMENT_CANCELLED', checkedAt: now } });
      } else await checkPayment(deps, row.id, now);
    } catch (error) {
      log.warn(`Order payment ${row.id}: ending a stray checkout failed: ${message(error)}`);
    }
  }

  const due = await deps.prisma.marketOrder.findMany({ where: { status: 'awaiting_payment', payBy: { lte: new Date(now.getTime() - PAY_GRACE_MS) } }, include: { payment: true }, orderBy: { payBy: 'asc' } });
  let expired = 0;
  for (const order of due) {
    try {
      const ended = order.payment ? await endCheckout(deps, order.payment.id, now) : 'ended';
      if (ended === 'paid') paid += 1;
      if (ended === 'in_progress') log.log(`Order ${order.id}: a payment is still in progress at Maya, so the items stay held`);
      if (ended !== 'ended') continue;
      await deps.prisma.$transaction((tx) => changeMarketOrderStatus(tx, { outbox: deps.outbox }, { marketOrderId: order.id, from: 'awaiting_payment', action: 'expire_payment', actorUserId: null, now }));
      expired += 1;
    } catch (error) {
      if (!(error instanceof ConflictException)) log.error(`Order ${order.id}: ${message(error)}`);
    }
  }
  return { paid, expired };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
