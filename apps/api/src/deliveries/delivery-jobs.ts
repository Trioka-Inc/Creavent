import { ConflictException, Logger } from '@nestjs/common';
import { marketOrderNumber, type DeliveryDropoff, type DeliveryPickup } from '@creavent/shared';
import type { PgBoss } from 'pg-boss';
import { Prisma, type DeliveryStatus, type PrismaClient } from '../generated/prisma/client.js';
import { BOOK_DELIVERY_QUEUE } from '../notifications/boss.service.js';
import type { OutboxService } from '../notifications/outbox.service.js';
import type { PrismaService, Tx } from '../prisma/prisma.service.js';
import { changeDeliveryStatus, type DeliveryAction } from './delivery-status.js';
import type { DeliveryJob, DeliveryProvider, DeliveryProviderName, ProviderUpdate } from './provider.js';

// The worker's delivery jobs for automated providers (docs/event-shop/03-payments-and-delivery.md §3.4): book-delivery
// and refresh-deliveries. Plain functions, so tests call them directly (03 §10.1).
export type DeliveryJobDeps = { outbox: OutboxService; providers: Record<DeliveryProviderName, DeliveryProvider> };
type Db = PrismaClient | PrismaService;

// Then staff (03 §3.4, proposed in 01 §6).
const MAX_ATTEMPTS = 3;
const INTERRUPTED = 'Booking was interrupted. Check the provider before booking again.';
// Longer than any retry backoff and the job's 2-minute expiry: the job is gone (01 §6).
const STUCK_MS = 10 * 60_000;

// Each step's place on the way to the door (03 §3.2), and the step after it.
const RANK: Partial<Record<DeliveryStatus, number>> = { pending: 0, booking: 1, booked: 2, rider_assigned: 3, picked_up: 4, delivered: 5 };
const NEXT: Partial<Record<DeliveryStatus, { action: DeliveryAction; to: DeliveryStatus }>> = {
  booked: { action: 'assign_rider', to: 'rider_assigned' },
  rider_assigned: { action: 'pick_up', to: 'picked_up' },
  picked_up: { action: 'deliver', to: 'delivered' },
};

// A move someone else made first (a stale status guard) is not an error here.
const unlessMoved = (error: unknown) => {
  if (!(error instanceof ConflictException)) throw error;
};

const payloadOf = (u: { providerStatus?: string; raw?: unknown; error?: string }) => ({ providerStatus: u.providerStatus, raw: u.raw }) as Prisma.InputJsonObject;

// book-delivery, for one delivery (03 §3.4). Throws only to have pg-boss try again after a confirmed "nothing booked".
export async function bookDelivery(prisma: Db, deps: DeliveryJobDeps, deliveryId: string) {
  const delivery = await prisma.delivery.findUnique({ where: { id: deliveryId }, include: bookingInclude });
  if (!delivery || deps.providers[delivery.provider].manual) return;
  const step = { deliveryId, actorUserId: null };
  // A run stopped mid-call (a restart, or the job expired): the outcome is unclear, so never book again blindly.
  if (delivery.status === 'booking') {
    await prisma.$transaction((tx) => changeDeliveryStatus(tx, deps, { ...step, from: 'booking', action: 'hand_to_staff', data: { lastError: INTERRUPTED } })).catch(unlessMoved);
    return;
  }
  if (delivery.status !== 'pending') return;
  // The claim: a compare-and-set, so two runs can't both reach book (03 §3.5).
  let attempt: number;
  try {
    attempt = await prisma.$transaction(async (tx) => {
      await changeDeliveryStatus(tx, deps, { ...step, from: 'pending', action: 'start_booking', data: { attempts: { increment: 1 } } });
      return (await tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, select: { attempts: true } })).attempts;
    });
  } catch (error) {
    unlessMoved(error);
    return;
  }
  const provider = deps.providers[delivery.provider];
  const result = await provider.book(deliveryJob(delivery, attempt)).catch((error: Error) => ({ outcome: 'needs_staff' as const, error: `The courier's answer was unclear: ${error.message}` }));
  const retry = result.outcome === 'retry' && attempt < MAX_ATTEMPTS;
  const saved = await prisma.$transaction(async (tx) => {
    if (result.outcome === 'booked') {
      const u = result.update;
      try {
        await changeDeliveryStatus(tx, deps, { ...step, from: 'booking', action: 'book', data: { externalRef: u.externalRef, fareAmount: u.fareAmount, lastError: null }, payload: payloadOf(u) });
      } catch (error) {
        unlessMoved(error);
        return false;
      }
      await moveForward(tx, deps, deliveryId, 'booked', u);
    } else if (retry) {
      await changeDeliveryStatus(tx, deps, { ...step, from: 'booking', action: 'retry_booking', data: { lastError: result.error }, payload: payloadOf(result) });
    } else {
      const lastError = result.outcome === 'retry' ? `${result.error} (after ${attempt} tries)` : result.error;
      await changeDeliveryStatus(tx, deps, { ...step, from: 'booking', action: 'hand_to_staff', data: { lastError }, payload: payloadOf(result) });
    }
    return true;
  });
  // The call outlasted the job, and its next run handed the delivery to staff: undo this booking, so no second rider comes.
  if (!saved && result.outcome === 'booked') {
    const ref = result.update.externalRef!;
    const canceled = await provider.cancel(ref).catch((error: Error) => ({ canceled: false as const, reason: error.message }));
    const note = canceled.canceled ? `Canceled ${ref}: the courier booked it after it went to staff` : `The courier booked ${ref} after it went to staff and didn't cancel it (${canceled.reason}). Cancel it with the courier.`;
    await prisma.deliveryEvent.create({ data: { deliveryId, kind: 'job', note, payload: payloadOf(result.update) } });
    if (!canceled.canceled) new Logger('BookDelivery').error(`Delivery ${deliveryId}: ${note}`);
  }
  if (retry) throw new Error(`Delivery ${deliveryId} not booked yet (${result.error}); trying again`);
}

// refresh-deliveries, every minute (03 §3.4): where the courier is with each booked delivery, and the deliveries whose
// booking job is gone. One delivery per transaction; an error is logged and the run moves on.
export async function refreshDeliveries(prisma: Db, deps: DeliveryJobDeps & { boss: PgBoss }, now = new Date()) {
  const logger = new Logger('RefreshDeliveries');
  const automated = Object.values(deps.providers).filter((p) => !p.manual).map((p) => p.name);
  const stuck = await prisma.delivery.findMany({ where: { provider: { in: automated }, status: { in: ['pending', 'booking'] }, updatedAt: { lt: new Date(now.getTime() - STUCK_MS) } }, take: 50 });
  for (const d of stuck) {
    // Its job is still waiting (the worker was down): it books the delivery once the worker is back.
    if ((await deps.boss.findJobs(BOOK_DELIVERY_QUEUE, { key: d.id })).some((job) => ['created', 'retry', 'active'].includes(job.state))) continue;
    const lastError = 'No booking answer for 10 minutes. Check the provider before booking again.';
    await prisma.$transaction((tx) => changeDeliveryStatus(tx, deps, { deliveryId: d.id, from: d.status, action: 'hand_to_staff', actorUserId: null, data: { lastError } })).catch(unlessMoved);
  }
  const booked = await prisma.delivery.findMany({
    where: { provider: { in: automated }, status: { in: ['booked', 'rider_assigned', 'picked_up'] }, externalRef: { not: null } },
    orderBy: { updatedAt: 'asc' },
    take: 50,
  });
  for (const d of booked) {
    try {
      const u = await deps.providers[d.provider].refresh(d.externalRef!);
      // A failure or a cancel the courier reports goes to staff, never straight to an end (03 §3.2, §3.6).
      const handOver = u.status === 'needs_staff' || u.status === 'failed' || u.status === 'canceled';
      await prisma.$transaction((tx) =>
        handOver
          ? changeDeliveryStatus(tx, deps, { deliveryId: d.id, from: d.status, action: 'hand_to_staff', actorUserId: null, data: { lastError: u.error ?? `The courier reported ${u.providerStatus ?? u.status}` }, payload: payloadOf(u) })
          : moveForward(tx, deps, d.id, d.status, u),
      );
    } catch (error) {
      logger.error(`Delivery ${d.id}: ${(error as Error).message}`);
    }
  }
  return { stuck: stuck.length, checked: booked.length };
}

// Forward only (03 §3.2): one step at a time up to the courier's status, so each step keeps its time and emails. An
// equal or earlier status changes nothing and logs nothing (a late or repeated update).
// shortcut: rider details are taken on the step to rider_assigned only; a rider change at the same step is ignored
// until a courier that changes riders (GrabExpress) is wired.
async function moveForward(tx: Tx, deps: DeliveryJobDeps, deliveryId: string, from: DeliveryStatus, u: ProviderUpdate) {
  let at = from;
  for (let next = NEXT[at]; next && u.status && (RANK[u.status] ?? -1) > RANK[at]!; next = NEXT[at]) {
    const rider = next.action === 'assign_rider' ? { riderName: u.riderName, riderPhone: u.riderPhone, vehiclePlate: u.vehiclePlate } : {};
    await changeDeliveryStatus(tx, deps, { deliveryId, from: at, action: next.action, actorUserId: null, data: rider, payload: payloadOf(u) });
    at = next.to;
  }
}

// What the courier gets (03 §3.1, 05 §8.1), from the snapshots taken when the order was placed (01 §9.2): one pickup at
// the venue, every booth still paid as a stop, in slot label order.
// shortcut: the drop-off note is the address's notes for the rider; GrabExpress's full driver note (03 §4.2) comes
// with its phase.
const bookingInclude = { marketOrder: { include: { orders: { where: { status: 'paid' }, include: { items: true } } } } } satisfies Prisma.DeliveryInclude;
type BookingRow = Prisma.DeliveryGetPayload<{ include: typeof bookingInclude }>;

export function pickupStops(orders: { pickupSnapshot: unknown }[]) {
  return orders.map((o) => (o.pickupSnapshot ?? {}) as DeliveryPickup).sort((a, b) => (a.slotLabel ?? '').localeCompare(b.slotLabel ?? ''));
}

function deliveryJob(d: BookingRow, attempt: number): DeliveryJob {
  const booths = [...d.marketOrder.orders].sort((a, b) => ((a.pickupSnapshot as DeliveryPickup | null)?.slotLabel ?? '').localeCompare((b.pickupSnapshot as DeliveryPickup | null)?.slotLabel ?? ''));
  const stops = pickupStops(booths);
  const p = stops[0] ?? ({ shopName: '' } as DeliveryPickup);
  const o = (d.marketOrder.dropoffSnapshot ?? {}) as DeliveryDropoff;
  const many = stops.length > 1;
  return {
    deliveryId: d.id,
    orderReference: marketOrderNumber(d.marketOrder.number),
    attempt,
    pickup: {
      name: many ? `${p.eventName ?? p.venueName ?? 'Market'} (${stops.length} booths)` : p.shopName,
      contactName: p.vendorName ?? p.shopName,
      phone: p.vendorPhone ?? '',
      addressLine: [p.venueName, p.addressLine].filter(Boolean).join(', '),
      barangay: p.barangay ?? null,
      city: p.city ?? '',
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      keywords: [p.venueName, `booth ${stops.map((s) => s.slotLabel).filter(Boolean).join(', ')}`].filter(Boolean).join(', '),
      note: [p.entryNotes, many ? `Collect from: ${stops.map((s) => `${s.slotLabel} ${s.shopName}`).join('; ')}` : null].filter(Boolean).join(' '),
    },
    stops: stops.map((s, i) => ({
      shopName: s.shopName,
      slotLabel: s.slotLabel ?? '',
      vendorName: s.vendorName ?? null,
      vendorPhone: s.vendorPhone ?? null,
      items: booths[i]!.items.map((item) => ({ name: item.nameSnapshot, quantity: item.quantity })),
    })),
    dropoff: {
      name: o.recipientName,
      contactName: o.recipientName,
      phone: o.phone ?? '',
      addressLine: o.addressLine ?? '',
      barangay: o.barangay ?? null,
      city: o.city ?? '',
      latitude: Number(o.latitude),
      longitude: Number(o.longitude),
      keywords: (o.notes ?? '').slice(0, 100),
      note: o.notes ?? '',
    },
    items: booths.flatMap((b) => b.items.map((i) => ({ name: i.nameSnapshot, quantity: i.quantity }))),
    goodsValue: booths.reduce((a, b) => a.add(b.subtotal), new Prisma.Decimal(0)).toFixed(2),
  };
}
