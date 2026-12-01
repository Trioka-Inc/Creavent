import { marketDayWindow, type MarketDayWindow } from '@creavent/shared';
import type { Event } from '../generated/prisma/client.js';

type WindowEvent = Pick<Event, 'status' | 'moderationState' | 'hostVendorProfileId' | 'orderingEnabled' | 'latitude' | 'longitude' | 'startsAt' | 'endsAt'>;

// The event takes orders at all (00 §4, ordering window; 01 §5.8): an
// organizer's announced, visible event with the organizer's switch on and a
// venue pin. Pop-ups take no orders (00 §3).
export function eventTakesOrders(e: WindowEvent) {
  return (
    e.status === 'announced' &&
    e.moderationState === 'visible' &&
    e.hostVendorProfileId === null &&
    e.orderingEnabled &&
    e.latitude !== null &&
    e.longitude !== null &&
    e.startsAt !== null &&
    e.endsAt !== null
  );
}

// The booth takes orders: the slot is reserved, the vendor turned on "Take
// orders online", and their role and account are in good standing.
export function boothTakesOrders(b: { assignmentStatus: string; ordersEnabledAt: Date | null; roleSuspendedAt: Date | null | undefined; userDeletedAt: Date | null }) {
  return b.assignmentStatus === 'reserved' && b.ordersEnabledAt !== null && !b.roleSuspendedAt && !b.userDeletedAt;
}

// Today's window, once the event and booth take orders. Only placing an
// order checks it (00 §4).
export function eventWindow(e: WindowEvent, now: Date, cutoffMinutes: number): MarketDayWindow | null {
  if (!eventTakesOrders(e)) return null;
  return marketDayWindow({ startsAt: e.startsAt!, endsAt: e.endsAt! }, now, cutoffMinutes);
}
