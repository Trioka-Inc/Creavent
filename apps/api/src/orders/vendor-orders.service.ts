import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { declineOrderSchema, VendorOrders } from '@creavent/shared';
import type { z } from 'zod';
import { vendorProfile } from '../applications/vendor-profile.js';
import { appConfig } from '../config.js';
import { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { OutboxService } from '../notifications/outbox.service.js';
import { PaymentsService } from '../order-payments/payments.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { changeOrderStatus, failPaidBooth } from './order-status.js';
import { orderInclude, toVendorOrder } from './order-views.js';
import { eventWindow } from './ordering-window.js';

const OPEN = ['placed', 'accepted', 'paid'] as const;

// The vendor's order inbox and answers (docs/event-shop/01-data-and-api.md §5.5,
// 02 P6). Reads work for a suspended vendor; answers need the role in good standing.
@Injectable()
export class VendorOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly outbox: OutboxService,
    private readonly payments: PaymentsService,
  ) {}

  // Polled every 5 seconds while a vendor page is open, so it reads the
  // (vendor, status, placed_at) index: every waiting order (at most one per
  // consumer), so none is ever left out, and at most 50 others.
  async inbox(userId: string, view: 'open' | 'done'): Promise<VendorOrders> {
    const vendor = await vendorProfile(this.prisma, userId, { read: true });
    const now = new Date();
    const find = (status: Prisma.OrderWhereInput['status'], take?: number) =>
      this.prisma.order.findMany({ where: { vendorProfileId: vendor.id, status }, include: orderInclude, orderBy: view === 'open' ? { acceptBy: 'asc' } : { placedAt: 'desc' }, take });
    const [orders, openCount, assignments, role] = await Promise.all([
      view === 'open' ? Promise.all([find('placed'), find({ in: ['accepted', 'paid'] }, 50)]).then(([placed, rest]) => [...placed, ...rest]) : find({ notIn: [...OPEN] }, 50),
      this.prisma.order.count({ where: { vendorProfileId: vendor.id, status: 'placed' } }),
      this.prisma.slotAssignment.findMany({ where: { vendorProfileId: vendor.id, status: 'reserved', event: { status: 'announced' } }, include: { event: true } }),
      this.prisma.userRole.findUniqueOrThrow({ where: { userId_role: { userId, role: 'vendor' } } }),
    ]);
    const cutoff = appConfig().orderCutoffMinutes;
    const takes = vendor.ordersEnabledAt !== null && !role.suspendedAt;
    const orderingNow = takes
      ? assignments.flatMap((a) => {
          const window = eventWindow(a.event, now, cutoff);
          return window?.open ? [{ eventId: a.event.id, eventName: a.event.name, closesAt: window.closesAt.toISOString() }] : [];
        })
      : [];
    return { serverTime: now.toISOString(), openCount, orderingNow, payMinutes: appConfig().orderPayMinutes, orders: orders.map((o) => toVendorOrder(o, this.files, now)) };
  }

  async one(userId: string, id: string) {
    const vendor = await vendorProfile(this.prisma, userId, { read: true });
    return toVendorOrder(await this.own(this.prisma, vendor.id, id), this.files);
  }

  // One tap (00 §2). The web app holds it for the 10-second Undo before it
  // calls this (01 §5.5). The market must still be on and the slot reserved.
  async accept(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const vendor = await vendorProfile(tx, userId);
      const order = await this.own(tx, vendor.id, id);
      const assignment = await tx.slotAssignment.findUniqueOrThrow({ where: { id: order.slotAssignmentId } });
      if (order.status === 'placed' && (order.event.status !== 'announced' || order.event.moderationState !== 'visible' || assignment.status !== 'reserved')) {
        throw new ConflictException("This order can't be accepted: the market or your slot isn't open anymore");
      }
      await changeOrderStatus(tx, { outbox: this.outbox }, { orderId: id, from: order.status, action: 'accept', actorUserId: userId });
    });
    return this.one(userId, id);
  }

  async decline(userId: string, id: string, input: z.output<typeof declineOrderSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const vendor = await vendorProfile(tx, userId);
      const order = await this.own(tx, vendor.id, id);
      await changeOrderStatus(tx, { outbox: this.outbox }, {
        orderId: id,
        from: order.status,
        action: 'decline',
        actorUserId: userId,
        data: { declineReason: input.reason, declineNote: input.note },
        reason: input.reason,
      });
    });
    return this.one(userId, id);
  }

  // Before payment only, with a reason, for example "Accepted by mistake" (00 §4). Once payment is open, the market
  // order's checkout is ended at Maya first, so the customer can't pay the old total after the cancel (03 §2.5, 05 §4.4).
  async cancel(userId: string, id: string, reason: string) {
    const order = await this.own(this.prisma, (await vendorProfile(this.prisma, userId)).id, id);
    const payment = order.marketOrder.payment;
    if (order.status === 'accepted' && payment && order.marketOrder.status === 'awaiting_payment') {
      const ended = await this.payments.endCheckout(payment.id);
      if (ended === 'paid') throw new ConflictException("The customer just paid, so this order can't be canceled");
      if (ended === 'in_progress') throw new ConflictException("The customer is paying right now, so the order can't be canceled. Try again in a few minutes.");
    }
    await this.prisma.$transaction(async (tx) => {
      const vendor = await vendorProfile(tx, userId);
      const order = await this.own(tx, vendor.id, id);
      await changeOrderStatus(tx, { outbox: this.outbox }, { orderId: id, from: order.status, action: 'cancel', actorUserId: userId, canceledBy: 'vendor', reason });
    });
    return this.one(userId, id);
  }

  // "Can't hand it over" (05 §5.3): a paid order the rider hasn't picked up. The booth's goods are refunded, and the
  // delivery carries on for the other booths.
  async cannotHandOver(userId: string, id: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const vendor = await vendorProfile(tx, userId);
      const order = await this.own(tx, vendor.id, id);
      await failPaidBooth(tx, this.outbox, order.id, userId, reason);
    });
    return this.one(userId, id);
  }

  // "Take orders online" (00 §4). Turning it on is accepting the Vendor
  // Terms, which the request schema requires. Orders already placed carry on.
  async setOrdering(userId: string, enabled: boolean) {
    const vendor = await vendorProfile(this.prisma, userId);
    const updated = await this.prisma.vendorProfile.update({ where: { id: vendor.id }, data: { ordersEnabledAt: enabled ? (vendor.ordersEnabledAt ?? new Date()) : null } });
    return { ordersEnabledAt: updated.ordersEnabledAt?.toISOString() ?? null };
  }

  // Another vendor's order is Not found, so ids can't be probed.
  private async own(db: Tx | PrismaService, vendorProfileId: string, id: string) {
    const order = await db.order.findFirst({ where: { id, vendorProfileId }, include: orderInclude });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }
}
