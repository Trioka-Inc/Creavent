import { orderNumber, type ConsumerOrder, type VendorOrder } from '@creavent/shared';
import { appConfig } from '../config.js';
import type { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { mayaOutcome } from '../order-payments/maya-client.js';

export const orderInclude = {
  event: true,
  // Name order: Postgres returns a relation in any order (the (order_id, product_id) index gives product id order).
  items: { orderBy: { nameSnapshot: 'asc' }, include: { product: { include: { photos: { include: { file: true }, orderBy: { sortOrder: 'asc' }, take: 1 } } } } },
  vendorProfile: { include: { user: { include: { avatarFile: true } } } },
  payment: true,
  // The latest delivery: at most one is active (01 §2.10).
  deliveries: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.OrderInclude;

export type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

// The snapshot keys of 01 §9.2 that these views read. Null after retention.
type Dropoff = { label: string | null; recipientName: string; phone: string; addressLine: string; landmark: string; barangay: string; city: string; notes: string | null };
type Pickup = { slotLabel: string };

function common(o: OrderRow, files: FilesService, now: Date) {
  return {
    id: o.id,
    number: orderNumber(o.number),
    status: o.status,
    items: o.items.map((i) => {
      const photo = i.product.photos[0];
      return { productId: i.productId, name: i.nameSnapshot, photoUrl: photo ? files.url(photo.file.storageKey) : null, unitPrice: Number(i.unitPrice), quantity: i.quantity, lineTotal: Number(i.lineTotal) };
    }),
    subtotal: Number(o.subtotal),
    currency: o.currency,
    declineReason: o.declineReason,
    declineNote: o.declineNote,
    cancelReason: o.cancelReason,
    canceledBy: o.canceledBy,
    failReason: o.failReason,
    placedAt: o.placedAt.toISOString(),
    acceptBy: o.acceptBy.toISOString(),
    payBy: o.payBy?.toISOString() ?? null,
    payExtendedAt: o.payExtendedAt?.toISOString() ?? null,
    paidAt: o.paidAt?.toISOString() ?? null,
    serverTime: now.toISOString(),
  };
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

// The rider, for both sides (04 §5 Q10): the name, number and plate only while the rider is on the job, as the
// pages show them. riderAssignedAt stays, so a rider sent back reads as a delivery problem (02 P8); a new
// booking clears it. Never the provider, the booking reference or the fare.
const rider = (d: OrderRow['deliveries'][number]) => {
  const onTheJob = d.status === 'rider_assigned' || d.status === 'picked_up';
  return {
    status: d.status,
    riderName: onTheJob ? d.riderName : null,
    riderPhone: onTheJob ? d.riderPhone : null,
    vehiclePlate: onTheJob ? d.vehiclePlate : null,
    riderAssignedAt: iso(d.riderAssignedAt),
  };
};

// Never the vendor's name or phone, or the commission (01 §5.4).
export function toConsumerOrder(o: OrderRow, files: FilesService, now = new Date()): ConsumerOrder {
  const dropoff = o.dropoffSnapshot as Dropoff | null;
  const avatar = o.vendorProfile.user.avatarFile;
  const p = o.payment;
  const d = o.deliveries[0];
  // Maya is authenticating or processing it, or says paid while staff look at an amount that doesn't match:
  // the items stay held and Pay waits (00 §4, 03 §2.4.4, §2.4.6).
  const inProgress = p?.status === 'pending' && p.providerStatus !== null && ['in_progress', 'paid'].includes(mayaOutcome(p.providerStatus));
  return {
    ...common(o, files, now),
    event: { slug: o.event.slug, name: o.event.name },
    shop: { shopName: o.vendorProfile.shopName, slug: o.vendorProfile.slug, slotLabel: (o.pickupSnapshot as Pickup | null)?.slotLabel ?? '', avatarUrl: avatar ? files.url(avatar.storageKey) : null },
    deliveryFee: Number(o.deliveryFee),
    deliveryDistanceKm: Number(o.deliveryDistanceKm),
    total: Number(o.total),
    dropoff: dropoff && {
      label: dropoff.label,
      recipientName: dropoff.recipientName,
      phone: dropoff.phone,
      addressLine: dropoff.addressLine,
      landmark: dropoff.landmark,
      barangay: dropoff.barangay,
      city: dropoff.city,
      notes: dropoff.notes,
    },
    canCancel: (o.status === 'placed' && o.acceptBy > now) || o.status === 'accepted',
    canPay: o.status === 'accepted' && o.payBy !== null && o.payBy > now && (p?.status === 'pending' || p?.status === 'failed') && !inProgress,
    payExtensionMinutes: appConfig().orderPayExtensionMinutes,
    payment: p && { status: p.status, inProgress, amount: Number(p.amount), method: p.method, paidAt: p.paidAt?.toISOString() ?? null },
    delivery: d ? { ...rider(d), pickedUpAt: iso(d.pickedUpAt), deliveredAt: iso(d.deliveredAt) } : null,
  };
}

// The recipient's first name, mobile number, barangay and city only, never
// the full address (Glenn, 2026-11-29; 01 §5.5).
export function toVendorOrder(o: OrderRow, files: FilesService, now = new Date()): VendorOrder {
  const dropoff = o.dropoffSnapshot as Partial<Dropoff> | null;
  return {
    ...common(o, files, now),
    event: { id: o.event.id, slug: o.event.slug, name: o.event.name },
    slotLabel: (o.pickupSnapshot as Pickup | null)?.slotLabel ?? '',
    commissionRate: Number(o.commissionRate),
    commissionAmount: Number(o.commissionAmount),
    vendorAmount: Number(o.subtotal.sub(o.commissionAmount)),
    recipientFirstName: dropoff?.recipientName?.trim().split(/\s+/)[0] ?? null,
    recipientPhone: dropoff?.phone ?? null,
    dropoffBarangay: dropoff?.barangay ?? null,
    dropoffCity: dropoff?.city ?? null,
    history: (
      [
        ['placed', o.placedAt],
        ['accepted', o.acceptedAt],
        ['declined', o.declinedAt],
        ['expired', o.expiredAt],
        ['canceled', o.canceledAt],
        ['paid', o.paidAt],
        ['payment_expired', o.paymentExpiredAt],
        ['completed', o.completedAt],
        ['failed', o.failedAt],
      ] as const
    ).flatMap(([status, at]) => (at ? [{ status, at: at.toISOString() }] : [])),
    delivery: o.deliveries[0] ? rider(o.deliveries[0]) : null,
  };
}
