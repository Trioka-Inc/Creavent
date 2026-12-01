import type { SlotPriceVisibility } from '../generated/prisma/client.js';
import type { PrismaService, Tx } from '../prisma/prisma.service.js';

// Which of these events' slot prices the viewer may see (docs/event-shop/01
// §4.1): all of them for an admin; otherwise all_vendors events, the viewer's
// own events, and approved_vendors events where their application is approved.
// One query for the approved applications, so Browse stays one round trip.
export async function eventsWithVisiblePrices(
  db: Tx | PrismaService,
  viewer: { id: string; isAdmin: boolean },
  events: { id: string; slotPriceVisibility: SlotPriceVisibility; organizerProfile: { userId: string } | null }[],
): Promise<Set<string>> {
  if (viewer.isAdmin) return new Set(events.map((e) => e.id));
  const visible = new Set(events.filter((e) => e.slotPriceVisibility === 'all_vendors' || e.organizerProfile?.userId === viewer.id).map((e) => e.id));
  const rest = events.filter((e) => !visible.has(e.id)).map((e) => e.id);
  if (rest.length === 0) return visible;
  const approved = await db.application.findMany({
    where: { eventId: { in: rest }, status: 'approved', vendorProfile: { userId: viewer.id } },
    select: { eventId: true },
  });
  for (const a of approved) visible.add(a.eventId);
  return visible;
}
