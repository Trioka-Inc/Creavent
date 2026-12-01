import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { orderNumber, type AdminDeliveries, type AdminDelivery, type DeliveryDropoff, type DeliveryPickup, type deliveryStaffActionSchema } from '@creavent/shared';
import type { z } from 'zod';
import { Prisma, type DeliveryStatus } from '../generated/prisma/client.js';
import { OutboxService } from '../notifications/outbox.service.js';
import { changeOrderStatus } from '../orders/order-status.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { changeDeliveryStatus, STALE_DELIVERY } from './delivery-status.js';
import { DELIVERY_PROVIDERS, type DeliveryProvider, type DeliveryProviderName } from './provider.js';

const VIEWS: Record<'needs_staff' | 'active', DeliveryStatus[]> = {
  needs_staff: ['needs_staff'],
  active: ['pending', 'booking', 'booked', 'rider_assigned', 'picked_up'],
};

const PICKED_UP = "The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive.";

const consoleInclude = { order: { include: { vendorProfile: true, event: true } } } satisfies Prisma.DeliveryInclude;
type ConsoleRow = Prisma.DeliveryGetPayload<{ include: typeof consoleInclude }>;
const iso = (d: Date | null) => d?.toISOString() ?? null;

function consoleOrder(d: ConsoleRow) {
  const o = d.order;
  return { id: o.id, number: orderNumber(o.number), paidAt: iso(o.paidAt), shopName: o.vendorProfile.shopName, slotLabel: (o.pickupSnapshot as DeliveryPickup | null)?.slotLabel ?? '', eventName: o.event.name };
}

// The staff delivery console (docs/event-shop/01-data-and-api.md §5.7, 02 P9, 03 §4). Admins only (the
// controller's AdminGuard). Staff book each delivery in the Maxim app and type back what it shows.
@Injectable()
export class AdminDeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    @Inject(DELIVERY_PROVIDERS) private readonly providers: Record<DeliveryProviderName, DeliveryProvider>,
  ) {}

  // Polled every 5 seconds. The earliest paid first, so nobody waits longest.
  async list(view: 'needs_staff' | 'active'): Promise<AdminDeliveries> {
    const [rows, needsStaff, active] = await Promise.all([
      this.prisma.delivery.findMany({ where: { status: { in: VIEWS[view] } }, include: consoleInclude, orderBy: { order: { paidAt: 'asc' } }, take: 100 }),
      this.prisma.delivery.count({ where: { status: { in: VIEWS.needs_staff } } }),
      this.prisma.delivery.count({ where: { status: { in: VIEWS.active } } }),
    ]);
    return {
      serverTime: new Date().toISOString(),
      counts: { needsStaff, active },
      deliveries: rows.map((d) => ({
        id: d.id,
        status: d.status,
        provider: d.provider,
        lastError: d.lastError,
        riderName: d.riderName,
        dropoffBarangay: (d.order.dropoffSnapshot as DeliveryDropoff | null)?.barangay ?? null,
        order: consoleOrder(d),
      })),
    };
  }

  async one(id: string): Promise<AdminDelivery> {
    const d = await this.prisma.delivery.findUnique({
      where: { id },
      include: { order: { include: { vendorProfile: true, event: true, items: { orderBy: { nameSnapshot: 'asc' } } } }, events: { orderBy: { createdAt: 'asc' }, include: { actor: true } } },
    });
    if (!d) throw new NotFoundException('Delivery not found');
    const o = d.order;
    return {
      id: d.id,
      status: d.status,
      provider: d.provider,
      externalRef: d.externalRef,
      quoteAmount: d.quoteAmount && Number(d.quoteAmount),
      fareAmount: d.fareAmount && Number(d.fareAmount),
      riderName: d.riderName,
      riderPhone: d.riderPhone,
      vehiclePlate: d.vehiclePlate,
      lastError: d.lastError,
      bookedAt: iso(d.bookedAt),
      riderAssignedAt: iso(d.riderAssignedAt),
      pickedUpAt: iso(d.pickedUpAt),
      deliveredAt: iso(d.deliveredAt),
      failedAt: iso(d.failedAt),
      serverTime: new Date().toISOString(),
      order: {
        ...consoleOrder(d),
        subtotal: Number(o.subtotal),
        deliveryFee: Number(o.deliveryFee),
        deliveryDistanceKm: Number(o.deliveryDistanceKm),
        failReason: o.failReason,
        items: o.items.map((i) => ({ name: i.nameSnapshot, quantity: i.quantity })),
      },
      // Copied at placement (01 §9.2): staff see both in full, to book (01 §9.2, 04 §5 Q15).
      pickup: o.pickupSnapshot as DeliveryPickup | null,
      dropoff: o.dropoffSnapshot as DeliveryDropoff | null,
      events: d.events.map((e) => ({ id: e.id, fromStatus: e.fromStatus, toStatus: e.toStatus, actorName: e.actor?.fullName ?? null, note: e.note, createdAt: e.createdAt.toISOString() })),
    };
  }

  // One staff step (03 §4.4), guarded on the status the page showed. Close as failed ends the delivery, then
  // the order, in one transaction (02 P9).
  async act(adminId: string, id: string, input: z.output<typeof deliveryStaffActionSchema>) {
    if (input.action === 'rebook') return this.rebook(adminId, id, input.from);
    await this.prisma.$transaction(async (tx) => this.step(tx, adminId, id, input)).catch((error: unknown) => {
      // deliveries_external_ref_key (01 §2.10): the same Maxim reference typed on a second delivery.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('This Maxim reference is already on another delivery');
      throw error;
    });
    return this.one(id);
  }

  // Book it by hand instead (03 §3.6 "Rebook in Maxim"): the courier's booking is canceled first when there is one,
  // then in one transaction the old row ends canceled and a staff_maxim row waits in Needs staff, where the console's
  // steps apply. Answers with the new delivery. Staff are on it, so no alert.
  private async rebook(adminId: string, id: string, from: DeliveryStatus) {
    const old = await this.prisma.delivery.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('Delivery not found');
    if (this.providers[old.provider].manual) throw new ConflictException('This delivery is already booked by hand');
    if (old.status !== from || from !== 'needs_staff') throw new ConflictException(STALE_DELIVERY);
    // The goods are with a rider: a second one can't fetch them (00 §4, canceled only before pickup).
    if (old.pickedUpAt) throw new ConflictException(PICKED_UP);
    if (old.externalRef) {
      const canceled = await this.providers[old.provider].cancel(old.externalRef).catch((error: Error) => ({ canceled: false as const, reason: `The courier didn't answer: ${error.message}` }));
      if (!canceled.canceled) throw new ConflictException(`The courier refused to cancel: ${canceled.reason}`);
    }
    const next = await this.prisma.$transaction(async (tx) => {
      const deps = { outbox: this.outbox };
      await changeDeliveryStatus(tx, deps, { deliveryId: id, from, action: 'cancel', actorUserId: adminId, note: 'Booked by hand instead' });
      const created = await tx.delivery.create({
        data: { orderId: old.orderId, provider: 'staff_maxim', quoteAmount: old.quoteAmount, events: { create: { kind: 'staff_action', toStatus: 'pending', actorUserId: adminId, note: 'Booked by hand instead of the courier' } } },
      });
      await changeDeliveryStatus(tx, deps, { deliveryId: created.id, from: 'pending', action: 'hand_to_staff', actorUserId: adminId });
      return created;
    });
    return this.one(next.id);
  }

  private async step(tx: Tx, adminId: string, id: string, input: Exclude<z.output<typeof deliveryStaffActionSchema>, { action: 'rebook' }>) {
    const delivery = await tx.delivery.findUnique({ where: { id } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    // A courier moves its own deliveries: staff step in once it needs a person, to book it by hand instead or close it.
    if (!this.providers[delivery.provider].manual && !(input.action === 'fail' && delivery.status === 'needs_staff')) throw new ConflictException('The courier is handling this delivery');
    // After pickup the goods are with the rider, so it can't go back to booking (00 §4): it fails instead.
    if (input.action === 'take_over' && input.from === 'picked_up') throw new ConflictException(STALE_DELIVERY);
    const deps = { outbox: this.outbox };
    const step = { deliveryId: id, from: input.from, actorUserId: adminId };
    if (input.action === 'book') {
      const fare = new Prisma.Decimal(input.fareAmount.toFixed(2));
      // A new booking has no rider yet, and settles the problem that sent it back.
      await changeDeliveryStatus(tx, deps, {
        ...step,
        action: 'book',
        data: { externalRef: input.externalRef, fareAmount: fare, riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: null, lastError: null },
        payload: { externalRef: input.externalRef, fareAmount: fare.toFixed(2) },
      });
    } else if (input.action === 'assign_rider') {
      const rider = { riderName: input.riderName, riderPhone: input.riderPhone, vehiclePlate: input.vehiclePlate };
      await changeDeliveryStatus(tx, deps, { ...step, action: 'assign_rider', data: rider, payload: rider });
    } else if (input.action === 'take_over') {
      await changeDeliveryStatus(tx, deps, { ...step, action: 'hand_to_staff', data: { lastError: input.note }, note: input.note });
    } else if (input.action === 'fail') {
      await changeDeliveryStatus(tx, deps, { ...step, action: 'fail', data: { lastError: input.note }, note: input.note });
      await changeOrderStatus(tx, deps, { orderId: delivery.orderId, from: 'paid', action: 'fail', actorUserId: adminId, reason: input.note });
    } else {
      await changeDeliveryStatus(tx, deps, { ...step, action: input.action });
    }
  }
}
