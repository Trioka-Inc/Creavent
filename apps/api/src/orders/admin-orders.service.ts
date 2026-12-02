import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { marketOrderNumber, orderNumber, paymentMethodLabel, type AdminRefunds } from '@creavent/shared';
import { writeAuditLog } from '../audit/audit-log.js';
import { Prisma } from '../generated/prisma/client.js';
import { OutboxService } from '../notifications/outbox.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { failPaidBooth } from './order-status.js';

// Staff's order tools for market orders (docs/event-shop/05-multi-booth-basket.md §6.3): closing one booth as failed,
// and recording refunds. Admins only (the controller's AdminGuard).
@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
  ) {}

  // One booth of a paid market order, before pickup: its goods are refunded, the delivery carries on for the rest.
  async failBooth(adminId: string, marketOrderId: string, orderId: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, marketOrderId } });
      if (!order) throw new NotFoundException('Order not found');
      await failPaidBooth(tx, this.outbox, order.id, adminId, reason);
    });
    return { ok: true as const };
  }

  // Due refunds first by age, so nobody waits longest; recorded ones newest first.
  async refunds(view: 'due' | 'refunded'): Promise<AdminRefunds> {
    const rows = await this.prisma.orderRefund.findMany({
      where: { status: view },
      include: { payment: { include: { marketOrder: { include: { event: true, consumer: true } } } }, order: { include: { vendorProfile: true } }, refundedBy: true },
      orderBy: view === 'due' ? { createdAt: 'asc' } : { refundedAt: 'desc' },
      take: 100,
    });
    return {
      refunds: rows.map((r) => {
        const mo = r.payment.marketOrder;
        return {
          id: r.id,
          kind: r.kind,
          amount: Number(r.amount),
          status: r.status,
          reason: r.reason,
          marketOrderId: mo.id,
          marketOrderNumber: marketOrderNumber(mo.number),
          orderNumber: r.order ? orderNumber(r.order.number) : null,
          shopName: r.order?.vendorProfile.shopName ?? null,
          eventName: mo.event.name,
          consumerName: mo.consumer.fullName,
          paymentMethod: r.payment.method ? paymentMethodLabel(r.payment.method) : null,
          createdAt: r.createdAt.toISOString(),
          refundedAt: r.refundedAt?.toISOString() ?? null,
          refundedByName: r.refundedBy?.fullName ?? null,
          note: r.note,
        };
      }),
    };
  }

  // A record only: staff refunded it outside the prototype (test mode, no money moves). Once every refund of a payment
  // adds up to what was paid, the payment reads refunded.
  async recordRefund(adminId: string, id: string, note: string) {
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.orderRefund.updateMany({ where: { id, status: 'due' }, data: { status: 'refunded', refundedAt: now, refundedByUserId: adminId, note } });
      if (count === 0) {
        if (!(await tx.orderRefund.findUnique({ where: { id } }))) throw new NotFoundException('Refund not found');
        throw new ConflictException('This refund was already recorded');
      }
      const refund = await tx.orderRefund.findUniqueOrThrow({ where: { id }, include: { payment: { include: { refunds: true } } } });
      await writeAuditLog(tx, { actorUserId: adminId, action: 'order_refund.record', entityType: 'order_refund', entityId: id, changes: { status: { from: 'due', to: 'refunded' } }, reason: note });
      const refunded = refund.payment.refunds.filter((r) => r.status === 'refunded').reduce((a, r) => a.add(r.amount), new Prisma.Decimal(0));
      if (refunded.gte(refund.payment.amount)) {
        await tx.orderPayment.updateMany({ where: { id: refund.orderPaymentId, status: 'paid' }, data: { status: 'refunded', refundedAt: now } });
      }
    });
    return { ok: true as const };
  }
}
