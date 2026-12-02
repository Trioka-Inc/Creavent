import { ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import type { ConsumerOrders } from '@creavent/shared';
import { appConfig } from '../config.js';
import { FilesService } from '../files/files.service.js';
import { OutboxService } from '../notifications/outbox.service.js';
import { PaymentsService } from '../order-payments/payments.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { changeMarketOrderStatus, lockMarketOrder } from './market-order-status.js';
import { changeOrderStatus } from './order-status.js';
import { marketOrderInclude, toConsumerOrder } from './order-views.js';

// The consumer's own orders: market orders across booths (docs/event-shop/01-data-and-api.md §5.4, 05 §6.1). Any
// signed-in user; another user's order is Not found.
@Injectable()
export class ConsumerOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly outbox: OutboxService,
    private readonly payments: PaymentsService,
  ) {}

  // Newest first, open ones on top (02 §3.1).
  async list(userId: string): Promise<ConsumerOrders> {
    const now = new Date();
    const orders = await this.prisma.marketOrder.findMany({ where: { consumerUserId: userId }, include: marketOrderInclude, orderBy: { placedAt: 'desc' }, take: 50 });
    const open = (s: string) => (s === 'waiting' || s === 'awaiting_payment' || s === 'paid' ? 0 : 1);
    return { serverTime: now.toISOString(), orders: orders.sort((a, b) => open(a.status) - open(b.status)).map((o) => toConsumerOrder(o, this.files, now)) };
  }

  async one(userId: string, id: string) {
    return toConsumerOrder(await this.own(this.prisma, userId, id), this.files);
  }

  // The whole market order: a shopper never cancels one booth (05 §5.3). Its checkout is ended at Maya first, so it
  // can't be paid after the cancel (03 §2.5).
  async cancel(userId: string, id: string) {
    const order = await this.own(this.prisma, userId, id);
    if (order.status === 'awaiting_payment' && order.payment) {
      const ended = await this.payments.endCheckout(order.payment.id);
      if (ended === 'paid') throw new ConflictException(`Your payment went through, so this order can't be canceled here. Email us at ${appConfig().supportEmail}.`);
      if (ended === 'in_progress') throw new ConflictException("Your payment is being confirmed, so the order can't be canceled right now. Try again in a few minutes.");
    }
    await this.prisma.$transaction(async (tx) => {
      // Locked before it's read, so a vendor's answer landing meanwhile is seen (05 §5.1).
      await lockMarketOrder(tx, order.id);
      let current = await this.own(tx, userId, order.id);
      const now = new Date();
      // Too late to cancel the waiting booths: record the expiries the job would (H3). Payment may open for the
      // booths that accepted, and that order can still be canceled.
      if (current.status === 'waiting' && current.acceptBy <= now) {
        for (const o of current.orders.filter((o) => o.status === 'placed')) {
          await changeOrderStatus(tx, { outbox: this.outbox }, { orderId: o.id, from: 'placed', action: 'expire', actorUserId: null, now });
        }
        current = await this.own(tx, userId, order.id);
        if (current.status !== 'awaiting_payment') return;
      }
      await changeMarketOrderStatus(tx, { outbox: this.outbox }, { marketOrderId: order.id, from: current.status, action: 'cancel', actorUserId: userId, canceledBy: 'consumer', now });
    });
    return this.one(userId, order.id);
  }

  // Pay and Try again: Maya's hosted page for this order (01 §5.4).
  async pay(userId: string, id: string) {
    const order = await this.own(this.prisma, userId, id);
    return this.payments.pay(order.id);
  }

  // On the way back from Maya, and every 5 seconds while the page says "Checking your payment" (03 §2.4.6).
  // Refused within 4 seconds of the last check, counted in the database: under the page's 5, because a
  // check moves checked_at to when Maya answered.
  async checkPayment(userId: string, id: string) {
    const order = await this.own(this.prisma, userId, id);
    if (order.status === 'awaiting_payment' && order.payment?.providerCheckoutId) {
      const now = new Date();
      const { count } = await this.prisma.orderPayment.updateMany({
        where: { id: order.payment.id, OR: [{ checkedAt: null }, { checkedAt: { lte: new Date(now.getTime() - 4000) } }] },
        data: { checkedAt: now },
      });
      if (count === 0) throw new HttpException('Checked a moment ago. Try again in a few seconds.', HttpStatus.TOO_MANY_REQUESTS);
      await this.payments.check(order.payment.id);
    }
    return this.one(userId, order.id);
  }

  // "Need 5 more minutes?" (00 §4, 01 §5.4): once, in the last minute before pay_by. A compare and set on the
  // pay_by it read, so a double tap adds the time once. No Maya call: a checkout lives an hour.
  async extendPayment(userId: string, id: string) {
    const order = await this.own(this.prisma, userId, id);
    const now = new Date();
    const extension = appConfig().orderPayExtensionMinutes;
    if (order.status !== 'awaiting_payment' || !order.payBy || order.payBy <= now) throw new ConflictException('Time to pay for this order has ended');
    if (order.payExtendedAt) throw new ConflictException('You already added time to this order');
    if (extension === 0) throw new ConflictException("This order can't get more time");
    if (order.payBy.getTime() - now.getTime() > 60_000) throw new ConflictException('You can add time in the last minute only');
    const { count } = await this.prisma.marketOrder.updateMany({
      where: { id: order.id, consumerUserId: userId, status: 'awaiting_payment', payExtendedAt: null, payBy: order.payBy },
      data: { payBy: new Date(order.payBy.getTime() + extension * 60_000), payExtendedAt: now },
    });
    if (count === 0) throw new ConflictException('You already added time to this order');
    return this.one(userId, order.id);
  }

  // A booth order's id opens its market order, so links from before market orders keep working (05 §6.1).
  private async own(db: Tx | PrismaService, userId: string, id: string) {
    const order =
      (await db.marketOrder.findFirst({ where: { id, consumerUserId: userId }, include: marketOrderInclude })) ??
      (await db.marketOrder.findFirst({ where: { consumerUserId: userId, orders: { some: { id } } }, include: marketOrderInclude }));
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }
}
