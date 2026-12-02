import { marketOrderNumber, orderNumber, type ConsumerOrder, type VendorOrder } from '@creavent/shared';
import { appConfig } from '../config.js';
import type { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { mayaOutcome } from '../order-payments/maya-client.js';

// Name order: Postgres returns a relation in any order (the (order_id, product_id) index gives product id order).
const itemsInclude = { orderBy: { nameSnapshot: 'asc' }, include: { product: { include: { photos: { include: { file: true }, orderBy: { sortOrder: 'asc' }, take: 1 } } } } } satisfies Prisma.Order$itemsArgs;

// The shopper's order: a market order and its booth orders (05 §6.1).
export const marketOrderInclude = {
  event: true,
  orders: { orderBy: { number: 'asc' }, include: { items: itemsInclude, vendorProfile: { include: { user: { include: { avatarFile: true } } } }, refund: true } },
  payment: { include: { refunds: true } },
  // The latest delivery: at most one is active (01 §2.10).
  deliveries: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.MarketOrderInclude;

export type MarketOrderRow = Prisma.MarketOrderGetPayload<{ include: typeof marketOrderInclude }>;

// The vendor's booth order, with what it shares with the other booths (05 §6.2).
export const orderInclude = {
  event: true,
  items: itemsInclude,
  marketOrder: { include: { payment: true, deliveries: { orderBy: { createdAt: 'desc' }, take: 1 }, orders: { select: { status: true } } } },
} satisfies Prisma.OrderInclude;

export type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

// The snapshot keys of 01 §9.2 that these views read. Null after retention.
type Dropoff = { label: string | null; recipientName: string; phone: string; addressLine: string; landmark: string; barangay: string; city: string; notes: string | null };
type Pickup = { slotLabel: string };

const iso = (d: Date | null) => d?.toISOString() ?? null;

type ItemRow = MarketOrderRow['orders'][number]['items'][number];
const items = (rows: ItemRow[], files: FilesService) =>
  rows.map((i) => {
    const photo = i.product.photos[0];
    return { productId: i.productId, name: i.nameSnapshot, photoUrl: photo ? files.url(photo.file.storageKey) : null, unitPrice: Number(i.unitPrice), quantity: i.quantity, lineTotal: Number(i.lineTotal) };
  });

const ends = (o: { declineReason: ConsumerOrder['booths'][number]['declineReason']; declineNote: string | null; cancelReason: string | null; canceledBy: ConsumerOrder['canceledBy']; failReason: string | null }) => ({
  declineReason: o.declineReason,
  declineNote: o.declineNote,
  cancelReason: o.cancelReason,
  canceledBy: o.canceledBy,
  failReason: o.failReason,
});

// The rider, for both sides (04 §5 Q10): the name, number and plate only while the rider is on the job, as the
// pages show them. riderAssignedAt stays, so a rider sent back reads as a delivery problem (02 P8); a new
// booking clears it. Never the provider, the booking reference or the fare.
const rider = (d: MarketOrderRow['deliveries'][number]) => {
  const onTheJob = d.status === 'rider_assigned' || d.status === 'picked_up';
  return {
    status: d.status,
    riderName: onTheJob ? d.riderName : null,
    riderPhone: onTheJob ? d.riderPhone : null,
    vehiclePlate: onTheJob ? d.vehiclePlate : null,
    riderAssignedAt: iso(d.riderAssignedAt),
  };
};

// The booths whose goods are in the total: before payment the waiting and accepted ones, after it the ones paid for
// that haven't failed (a failed booth is refunded).
const counted = (mo: MarketOrderRow) =>
  mo.orders.filter((o) => (mo.paidAt ? o.paidAt !== null && o.status !== 'failed' : o.status === 'placed' || o.status === 'accepted'));

// Never a vendor's name or phone, or the commission (01 §5.4).
export function toConsumerOrder(mo: MarketOrderRow, files: FilesService, now = new Date()): ConsumerOrder {
  const dropoff = mo.dropoffSnapshot as Dropoff | null;
  const p = mo.payment;
  const d = mo.deliveries[0];
  // Maya is authenticating or processing it, or says paid while staff look at an amount that doesn't match:
  // the items stay held and Pay waits (00 §4, 03 §2.4.4, §2.4.6).
  const inProgress = p?.status === 'pending' && p.providerStatus !== null && ['in_progress', 'paid'].includes(mayaOutcome(p.providerStatus));
  const subtotal = counted(mo).reduce((a, o) => a + Number(o.subtotal), 0);
  const refunds = p?.refunds ?? [];
  return {
    id: mo.id,
    number: marketOrderNumber(mo.number),
    status: mo.status,
    event: { slug: mo.event.slug, name: mo.event.name },
    booths: mo.orders.map((o) => {
      const avatar = o.vendorProfile.user.avatarFile;
      return {
        id: o.id,
        orderNumber: orderNumber(o.number),
        status: o.status,
        shopName: o.vendorProfile.shopName,
        slug: o.vendorProfile.slug,
        slotLabel: (o.pickupSnapshot as Pickup | null)?.slotLabel ?? '',
        avatarUrl: avatar ? files.url(avatar.storageKey) : null,
        items: items(o.items, files),
        subtotal: Number(o.subtotal),
        ...ends(o),
        refund: o.refund && { amount: Number(o.refund.amount), status: o.refund.status },
      };
    }),
    subtotal,
    deliveryFee: Number(mo.deliveryFee),
    deliveryDistanceKm: Number(mo.deliveryDistanceKm),
    // What was charged once paid; before that, what would be.
    total: mo.paidAt && p ? Number(p.amount) : subtotal + Number(mo.deliveryFee),
    currency: mo.currency,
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
    cancelReason: mo.cancelReason,
    canceledBy: mo.canceledBy,
    failReason: mo.failReason,
    placedAt: mo.placedAt.toISOString(),
    acceptBy: mo.acceptBy.toISOString(),
    paymentOpenedAt: iso(mo.paymentOpenedAt),
    payBy: iso(mo.payBy),
    payExtendedAt: iso(mo.payExtendedAt),
    paidAt: iso(mo.paidAt),
    serverTime: now.toISOString(),
    canCancel: (mo.status === 'waiting' && mo.acceptBy > now) || mo.status === 'awaiting_payment',
    canPay: mo.status === 'awaiting_payment' && mo.payBy !== null && mo.payBy > now && (p?.status === 'pending' || p?.status === 'failed') && !inProgress,
    payExtensionMinutes: appConfig().orderPayExtensionMinutes,
    payment: p && { status: p.status, inProgress, amount: Number(p.amount), method: p.method, paidAt: iso(p.paidAt) },
    refunds: {
      due: refunds.filter((r) => r.status === 'due').reduce((a, r) => a + Number(r.amount), 0),
      refunded: refunds.filter((r) => r.status === 'refunded').reduce((a, r) => a + Number(r.amount), 0),
    },
    delivery: d ? { ...rider(d), pickedUpAt: iso(d.pickedUpAt), deliveredAt: iso(d.deliveredAt) } : null,
  };
}

// The recipient's first name, mobile number, barangay and city only, never
// the full address (Glenn, 2026-11-29; 01 §5.5).
export function toVendorOrder(o: OrderRow, files: FilesService, now = new Date()): VendorOrder {
  const mo = o.marketOrder;
  const dropoff = mo.dropoffSnapshot as Partial<Dropoff> | null;
  // The delivery, and so the rider, only for a booth the rider collects from: paid, and not dropped out on its own
  // (when the whole delivery failed, every booth sees it end). A booth that declined or didn't answer never sees it.
  const d = o.paidAt && (o.status !== 'failed' || mo.status === 'failed') ? mo.deliveries[0] : undefined;
  return {
    id: o.id,
    number: orderNumber(o.number),
    status: o.status,
    items: items(o.items, files),
    subtotal: Number(o.subtotal),
    currency: o.currency,
    ...ends(o),
    placedAt: o.placedAt.toISOString(),
    acceptBy: o.acceptBy.toISOString(),
    payBy: iso(mo.payBy),
    payExtendedAt: iso(mo.payExtendedAt),
    paidAt: iso(o.paidAt),
    waitingForOtherBooths: o.status === 'accepted' && mo.status === 'waiting',
    paymentOpensBy: mo.acceptBy.toISOString(),
    boothCount: mo.orders.length,
    canFailHandover: o.status === 'paid' && !(d && (d.pickedUpAt || d.status === 'delivered')),
    serverTime: now.toISOString(),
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
    delivery: d ? rider(d) : null,
  };
}
