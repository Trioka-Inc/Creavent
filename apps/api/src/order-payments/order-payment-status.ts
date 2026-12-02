import { Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import { changeMarketOrderStatus, createRefund } from '../orders/market-order-status.js';
import { queueStaffAlert } from '../orders/order-status.js';
import type { Tx } from '../prisma/prisma.service.js';
import { mayaOutcome, type MayaPayment } from './maya-client.js';

export type Applied = 'paid' | 'late' | 'failed' | 'mismatch' | 'unchanged';

// Applies what Maya says about a market order's current checkout, from any of the three ways we learn it: the
// webhook, the consumer's check, and the every-minute job (03 §2.4.4, §2.4.6). One path, guarded on the
// payment's status and the checkout id, so a repeat or a race changes nothing twice.
// - PAYMENT_SUCCESS: paid once the amount and currency match (01 §3.3 `pay`). If the order is no longer
//   awaiting payment (canceled, or time ran out), it is a late payment: the order stays, a refund is due and staff are
//   alerted (05 §5.4).
// - A final failure (failed, cancelled, expired): the attempt is over (`fail`). "Try again" starts a new one.
// - Anything else: only the status we read is kept.
export async function applyMayaPayment(tx: Tx, outbox: OutboxService, input: { paymentId: string; maya: MayaPayment; now?: Date }): Promise<Applied> {
  const now = input.now ?? new Date();
  const { maya } = input;
  const row = await tx.orderPayment.findUniqueOrThrow({ where: { id: input.paymentId }, include: { marketOrder: true } });
  // An attempt "Try again" replaced: it ended final, so it can never turn paid.
  if (row.providerCheckoutId !== maya.id) return 'unchanged';
  await tx.orderPayment.update({ where: { id: row.id }, data: { providerStatus: maya.status, checkedAt: now } });

  const outcome = mayaOutcome(maya.status);
  if (outcome === 'paid') {
    if (row.status === 'paid' || row.status === 'refunded') return 'unchanged';
    // Maya sends the amount as a string or a number (03 §2.4.3): compared as Decimals, never floats.
    const amount = /^\d+(\.\d+)?$/.test(String(maya.amount)) ? new Prisma.Decimal(String(maya.amount)) : null;
    if (maya.isPaid !== true || maya.currency !== row.currency || !amount?.eq(row.amount)) {
      new Logger('Payments').error(`Order payment ${row.id}: Maya says ${maya.amount} ${maya.currency} paid, the order is ${row.amount.toFixed(2)} ${row.currency}`);
      // Once per checkout, not on every check.
      if (row.providerStatus !== maya.status) {
        await queueStaffAlert(tx, outbox, { reason: 'payment_problem', marketOrderId: row.marketOrderId, detail: `The paid amount doesn't match: Maya says ${maya.amount} ${maya.currency}, the order is ${row.amount.toFixed(2)} ${row.currency}.` });
      }
      return 'mismatch';
    }
    const { count } = await tx.orderPayment.updateMany({
      where: { id: row.id, status: { in: ['pending', 'failed', 'expired'] } },
      data: { status: 'paid', paidAt: now, method: maya.fundSource?.type ?? null },
    });
    if (count === 0) return 'unchanged';
    if (row.marketOrder.status === 'awaiting_payment') {
      await changeMarketOrderStatus(tx, { outbox }, { marketOrderId: row.marketOrderId, from: 'awaiting_payment', action: 'pay', actorUserId: null, now });
      return 'paid';
    }
    await createRefund(tx, { paymentId: row.id, orderId: null, kind: 'late_payment', amount: row.amount, reason: 'Paid after the order ended' });
    await queueStaffAlert(tx, outbox, { reason: 'late_payment', marketOrderId: row.marketOrderId, detail: 'Paid after time ran out or after the order was canceled. Refund it outside the prototype, then record the refund.' });
    return 'late';
  }
  if (outcome === 'over') {
    const { count } = await tx.orderPayment.updateMany({ where: { id: row.id, status: 'pending' }, data: { status: 'failed', failedAt: now } });
    return count ? 'failed' : 'unchanged';
  }
  return 'unchanged';
}
