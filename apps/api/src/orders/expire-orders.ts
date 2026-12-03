import { ConflictException, Logger } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { changeOrderStatus } from './order-status.js';

// The expire-orders job, every minute (docs/event-shop/01-data-and-api.md §6):
// placed booth orders nobody answered by accept_by. One order per transaction, and
// an order the vendor answered meanwhile is skipped. The last one of a market
// order settles it: payment opens for the booths that accepted, or it ends
// unfulfilled (05 §8.3). The pay_by part is
// runPaymentJobs (src/order-payments/checkout.ts), on the same schedule.
export async function expireOrders(prisma: PrismaClient | PrismaService, outbox: OutboxService, now = new Date()) {
  const due = await prisma.order.findMany({ where: { status: 'placed', acceptBy: { lte: now } }, select: { id: true }, orderBy: { acceptBy: 'asc' } });
  let expired = 0;
  for (const { id } of due) {
    try {
      await prisma.$transaction((tx) => changeOrderStatus(tx, { outbox }, { orderId: id, from: 'placed', action: 'expire', actorUserId: null, now }));
      expired += 1;
    } catch (error) {
      if (!(error instanceof ConflictException)) new Logger('ExpireOrders').error(`Order ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return expired;
}
