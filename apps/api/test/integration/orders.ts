import { manilaInstant, manilaParts } from '@creavent/shared';
import type { OrderStatus, PrismaClient } from '../../src/generated/prisma/client.js';
import { assignedSlot, eventParts } from './applications.js';
import { readyEvent } from './events.js';
import { createAddress, createOrganizer, createProduct, createUser, createVendor } from './factories.js';

const DAY = 86_400_000;

// An announced market running from yesterday to tomorrow, all day (00:00 to
// 23:59 Manila), with a venue pin and ordering on, and one vendor with a
// reserved slot who takes orders and has two products. Tests that need the
// window open set ORDER_CUTOFF_MINUTES to 0, so it is open all day.
export async function createLiveMarket(
  prisma: PrismaClient,
  overrides: Partial<{ startsAt: Date; endsAt: Date; ordersEnabled: boolean; orderingEnabled: boolean; pin: boolean }> = {},
) {
  const organizer = await createOrganizer(prisma);
  const now = Date.now();
  const eventId = await readyEvent(prisma, organizer.profile.id, {
    status: 'announced',
    startsAt: overrides.startsAt ?? manilaInstant(manilaParts(new Date(now - DAY)).date, '00:00'),
    endsAt: overrides.endsAt ?? manilaInstant(manilaParts(new Date(now + DAY)).date, '23:59'),
  });
  await prisma.event.update({
    where: { id: eventId },
    data: {
      orderingEnabled: overrides.orderingEnabled ?? true,
      ...(overrides.pin === false
        ? {}
        : { latitude: 7.07, longitude: 125.61, landmark: "Beside the covered court's main gate", barangay: 'Poblacion District', barangayPsgcCode: '1130700001', plusCode: '6QV74JCF+22' }),
    },
  });
  const vendor = await createVendor(prisma);
  await prisma.vendorProfile.update({ where: { id: vendor.profile.id }, data: { ordersEnabledAt: overrides.ordersEnabled === false ? null : new Date() } });
  const parts = await eventParts(prisma, eventId);
  const { assignment } = await assignedSlot(prisma, {
    eventId,
    vendorProfileId: vendor.profile.id,
    categoryId: parts.preloved.id,
    slotId: parts.slots[0]!.id,
    organizerUserId: organizer.user.id,
  });
  await prisma.slotAssignment.update({ where: { id: assignment.id }, data: { status: 'reserved', reservedAt: new Date() } });
  const jacket = await createProduct(prisma, vendor.profile.id, { name: 'Denim jacket', price: 450 });
  const tote = await createProduct(prisma, vendor.profile.id, { name: 'Vintage tote', price: 800 });
  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  return { organizer, event, vendor, assignment, products: [jacket, tote] as const };
}

export type LiveMarket = Awaited<ReturnType<typeof createLiveMarket>>;

// A consumer with a phone and a default address in Matina (2.47 km from the
// market's pin in a straight line).
export async function createConsumer(prisma: PrismaClient, overrides: { phone?: string | null } = {}) {
  const user = await createUser(prisma, { fullName: 'Ana Reyes', phone: overrides.phone === undefined ? '+639000000003' : overrides.phone });
  const address = await createAddress(prisma, user.id, { isDefault: true });
  return { user, address };
}

// An order straight in the database, in any status, as placing it would
// store it: 1 Denim jacket at ₱450 and 1 Vintage tote at ₱800, ₱65 delivery.
// An accepted one has its pay_by and its pending payment, as accept makes them.
export async function createOrder(
  prisma: PrismaClient,
  market: LiveMarket,
  consumerUserId: string,
  overrides: Partial<{ status: OrderStatus; acceptBy: Date; placedAt: Date; payBy: Date; canceledBy: 'consumer' | 'vendor' | 'staff' | 'system' }> = {},
) {
  const placedAt = overrides.placedAt ?? new Date();
  const status = overrides.status ?? 'placed';
  const ended = { accepted: 'acceptedAt', declined: 'declinedAt', expired: 'expiredAt', canceled: 'canceledAt' } as Record<string, string>;
  const accepted = status === 'accepted';
  return prisma.order.create({
    data: {
      eventId: market.event.id,
      slotAssignmentId: market.assignment.id,
      vendorProfileId: market.vendor.profile.id,
      consumerUserId,
      status,
      subtotal: 1250,
      deliveryFee: 65,
      deliveryDistanceKm: 3.46,
      deliveryFeeBasis: 'formula',
      commissionRate: 0.1,
      commissionAmount: 125,
      total: 1315,
      pickupSnapshot: { shopName: "Lola's Ukay", vendorName: 'Lola Reyes', vendorPhone: '+639000000002', slotLabel: 'A-01', latitude: 7.07, longitude: 125.61 },
      dropoffSnapshot: {
        label: 'Home',
        recipientName: 'Ana Reyes',
        phone: '+639000000003',
        addressLine: '12 Example St',
        landmark: 'Beside the green gate',
        barangay: 'Matina Crossing',
        city: 'Davao City',
        latitude: 7.06,
        longitude: 125.59,
        plusCode: '6QV73H6R+22',
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=7.06%2C125.59',
        notes: null,
      },
      courierConsentAt: placedAt,
      placedAt,
      acceptBy: overrides.acceptBy ?? new Date(placedAt.getTime() + 5 * 60_000),
      ...(ended[status] ? { [ended[status]]: new Date() } : {}),
      ...(status === 'declined' ? { declineReason: 'out_of_stock' as const } : {}),
      ...(status === 'canceled' ? { canceledBy: overrides.canceledBy ?? 'consumer' } : {}),
      ...(accepted ? { payBy: overrides.payBy ?? new Date(Date.now() + 10 * 60_000), payment: { create: { amount: 1315 } } } : {}),
      items: {
        create: [
          { productId: market.products[0].id, nameSnapshot: 'Denim jacket', unitPrice: 450, quantity: 1, lineTotal: 450 },
          { productId: market.products[1].id, nameSnapshot: 'Vintage tote', unitPrice: 800, quantity: 1, lineTotal: 800 },
        ],
      },
    },
  });
}
