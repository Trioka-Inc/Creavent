import { z } from 'zod';
import { deliveryStatusSchema } from './deliveries.js';
import { manilaInstant, manilaParts, optionalLongText, text } from './events.js';

// Ordering from a booth (docs/event-shop/00-overview.md §4, 01-data-and-api.md
// §2.7, §5.4, §5.5, §5.8). B4 covers placing an order and the vendor's answer,
// B5 paying, B6 its delivery.

export const orderStatusSchema = z.enum(['placed', 'accepted', 'declined', 'expired', 'canceled', 'paid', 'payment_expired', 'completed', 'failed']);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

// The shopper's side of a basket across booths (05 §4.1).
export const marketOrderStatusSchema = z.enum(['waiting', 'awaiting_payment', 'paid', 'completed', 'failed', 'unfulfilled', 'canceled', 'payment_expired']);
export type MarketOrderStatus = z.infer<typeof marketOrderStatusSchema>;

export const orderRefundStatusSchema = z.enum(['due', 'refunded']);
export const orderRefundKindSchema = z.enum(['booth_failed', 'delivery_failed', 'late_payment']);

export const orderCanceledBySchema = z.enum(['consumer', 'vendor', 'staff', 'system']);
export type OrderCanceledBy = z.infer<typeof orderCanceledBySchema>;

export const orderDeclineReasonSchema = z.enum(['out_of_stock', 'sold_at_booth', 'closing_soon', 'cannot_hand_over', 'other']);
export type OrderDeclineReason = z.infer<typeof orderDeclineReasonSchema>;

// What the vendor picks, and what the consumer reads (02 §4.3).
export const orderDeclineReasonLabels: Record<OrderDeclineReason, string> = {
  out_of_stock: 'Out of stock',
  sold_at_booth: 'Just sold at the booth',
  closing_soon: 'Closing soon',
  cannot_hand_over: "Can't hand it over now",
  other: 'Other',
};
export const orderDeclineReasonForConsumer: Record<OrderDeclineReason, string | null> = {
  out_of_stock: 'An item in your order is out of stock.',
  sold_at_booth: 'An item in your order just sold at the booth.',
  closing_soon: 'The booth is closing soon.',
  cannot_hand_over: "The vendor can't hand it over right now.",
  other: null,
};

export const deliveryFeeBasisSchema = z.enum(['formula', 'courier_quote']);

export const orderPaymentStatusSchema = z.enum(['pending', 'paid', 'expired', 'failed', 'refunded']);
export type OrderPaymentStatus = z.infer<typeof orderPaymentStatusSchema>;

// How Maya's fundSource.type reads on a receipt (03 §2.6). An unknown type is shown as Maya sent it.
export function paymentMethodLabel(type: string | null) {
  const labels: Record<string, string> = { card: 'Card', paymaya: 'Maya Wallet', 'maya-wallet': 'Maya Wallet', qrph: 'QR Ph', gcash: 'GCash' };
  return type ? (labels[type] ?? type) : 'Maya';
}

// Proposed limits (04 §5 Q9): 1 to 20 of each item, at most 20 lines per booth. No cap on booths (05 §2).
export const MAX_ORDER_QUANTITY = 20;
export const MAX_ORDER_LINES = 20;

// ORD-0042, like reports' RPT-0142.
export function orderNumber(n: number) {
  return `ORD-${String(n).padStart(4, '0')}`;
}

// MKT-0007: the shopper's order across booths (05 §4.2).
export function marketOrderNumber(n: number) {
  return `MKT-${String(n).padStart(4, '0')}`;
}

export type MarketDayWindow =
  | { open: true; closesAt: Date }
  | { open: false; reason: 'not_a_market_day' | 'before_opening' | 'after_cutoff'; nextOpensAt: Date | null };

// Whether orders are taken now (00 §4, ordering window): on a Manila date from
// the first to the last day, from the opening hour until `cutoffMinutes`
// before the closing hour. The hours are the same every day. `closesAt` is
// the last moment an order is taken; `nextOpensAt` the next opening, or null
// once the market has no day left.
export function marketDayWindow(schedule: { startsAt: Date | string; endsAt: Date | string }, now: Date, cutoffMinutes: number): MarketDayWindow {
  const start = manilaParts(schedule.startsAt);
  const end = manilaParts(schedule.endsAt);
  const day = manilaParts(now).date;
  const opens = (d: string) => manilaInstant(d, start.time);
  const nextDay = (d: string) => manilaParts(new Date(manilaInstant(d, '12:00').getTime() + 86_400_000)).date;
  if (day < start.date) return { open: false, reason: 'not_a_market_day', nextOpensAt: opens(start.date) };
  if (day > end.date) return { open: false, reason: 'not_a_market_day', nextOpensAt: null };
  const closesAt = new Date(manilaInstant(day, end.time).getTime() - cutoffMinutes * 60_000);
  if (now < opens(day)) return { open: false, reason: 'before_opening', nextOpensAt: opens(day) };
  if (now >= closesAt) return { open: false, reason: 'after_cutoff', nextOpensAt: day < end.date ? opens(nextDay(day)) : null };
  return { open: true, closesAt };
}

// ─── Switches ──────────────────────────────────────────────────────────────

// The organizer's "Let shoppers order at this event" (00 §4, events.ordering_enabled).
export const eventOrderingSchema = z.object({ enabled: z.boolean() });

// The vendor's "Take orders online". Turning it on accepts the Vendor Terms (00 §4).
export const vendorOrderingSchema = z
  .object({ enabled: z.boolean(), acceptTerms: z.literal(true).optional() })
  .refine((v) => !v.enabled || v.acceptTerms === true, { path: ['acceptTerms'], message: 'Accept the Vendor Terms to take orders online' });
export const vendorOrderingResponseSchema = z.object({ ordersEnabledAt: z.string().nullable() });

// ─── Live ordering status (00 §4: "Ordering status is always live") ─────────

// Read by the market and booth pages on every load and every minute, never
// cached with the market page, so a switch or a setting takes effect at once.
export const orderingStatusSchema = z.object({
  serverTime: z.string(),
  // The event takes orders at all: announced, visible, the organizer's switch
  // on, a venue pin, and the delivery fee config in place. The window inside
  // the day comes from marketDayWindow() with the schedule below.
  enabled: z.boolean(),
  startsAt: z.string(),
  endsAt: z.string(),
  cutoffMinutes: z.number().int(),
  acceptMinutes: z.number().int(),
  // DELIVERY_BASE_FEE for staff_maxim, null when the courier quotes each trip.
  deliveryFeeFrom: z.number().nullable(),
  deliveryCities: z.array(z.string()),
  eventName: z.string(),
  venueName: z.string().nullable(),
  // The booths with a reserved slot, and whether each takes orders now
  // (`orders_enabled_at` set, vendor in good standing).
  booths: z.array(z.object({ vendorProfileId: z.uuid(), slug: z.string().nullable(), shopName: z.string(), slotLabel: z.string(), takingOrders: z.boolean() })),
});
export type OrderingStatus = z.infer<typeof orderingStatusSchema>;

// ─── Quote and place ───────────────────────────────────────────────────────

export const orderItemsInputSchema = z
  .array(
    z.object({
      productId: z.uuid(),
      quantity: z.number().int('Use a whole number').min(1, 'Order at least 1').max(MAX_ORDER_QUANTITY, `Order at most ${MAX_ORDER_QUANTITY} of one item`),
    }),
  )
  .min(1, 'Add an item first')
  .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, 'Each item can be listed once');

// The delivery fee for one address (01 §5.8). Over DELIVERY_MAX_KM, or a
// trip the courier refuses: inRange false and no fee.
export const deliveryQuoteSchema = z.object({
  inRange: z.boolean(),
  fee: z.number().nullable(),
  distanceKm: z.number(),
  basis: deliveryFeeBasisSchema,
});
export type DeliveryQuote = z.infer<typeof deliveryQuoteSchema>;

// Items from any booths at the market (05 §6.1). Without an address (none saved yet), the quote answers the items
// and subtotal only (02 P5); without items, the delivery fee only.
export const orderQuoteRequestSchema = z
  .object({ addressId: z.uuid().optional(), items: orderItemsInputSchema.optional() })
  .refine((q) => q.addressId !== undefined || q.items !== undefined, 'Add an address or an item');

export const quotedItemSchema = z.object({
  productId: z.uuid(),
  name: z.string(),
  photoUrl: z.string().nullable(),
  unitPrice: z.number(),
  quantity: z.number().int(),
  lineTotal: z.number(),
});

export const orderQuoteSchema = z.object({
  delivery: deliveryQuoteSchema.optional(),
  items: z.array(quotedItemSchema).optional(),
  // The items grouped by booth, in slot label order.
  booths: z.array(z.object({ vendorProfileId: z.uuid(), shopName: z.string(), slotLabel: z.string(), items: z.array(quotedItemSchema), subtotal: z.number() })).optional(),
  subtotal: z.number().optional(),
  total: z.number().nullable().optional(),
});
export type OrderQuote = z.infer<typeof orderQuoteSchema>;

// The basket as the consumer saw it: the API refuses it when a price or the
// fee changed, and always uses the database's (01 §5.4). No consent field:
// the checkout shows a privacy notice (00 §4).
export const placeOrderSchema = z.object({
  addressId: z.uuid(),
  items: z
    .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(MAX_ORDER_QUANTITY), unitPrice: z.number().positive() }))
    .min(1, 'Add an item first')
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, 'Each item can be listed once'),
  deliveryFee: z.number().min(0),
});

// ─── Orders ────────────────────────────────────────────────────────────────

const orderItemSchema = z.object({ productId: z.uuid(), name: z.string(), photoUrl: z.string().nullable(), unitPrice: z.number(), quantity: z.number().int(), lineTotal: z.number() });

// The payment window (00 §4): pay_by is set on accept and moved once by the extension.
const orderPay = { payBy: z.string().nullable(), payExtendedAt: z.string().nullable(), paidAt: z.string().nullable() };

const orderEnd = {
  declineReason: orderDeclineReasonSchema.nullable(),
  declineNote: z.string().nullable(),
  cancelReason: z.string().nullable(),
  canceledBy: orderCanceledBySchema.nullable(),
  // Staff's reason when they closed the order as failed (02 P9).
  failReason: z.string().nullable(),
};

// The order's latest delivery, once paid (01 §5.4, §5.5). Never the provider, the booking reference or the fare.
// The rider only while on the job; riderAssignedAt marks a rider sent back (02 P8).
const orderDelivery = {
  status: deliveryStatusSchema,
  riderName: z.string().nullable(),
  riderPhone: z.string().nullable(),
  vehiclePlate: z.string().nullable(),
  riderAssignedAt: z.string().nullable(),
};

const dropoffSchema = z
  .object({ label: z.string().nullable(), recipientName: z.string(), phone: z.string(), addressLine: z.string(), landmark: z.string(), barangay: z.string(), city: z.string(), notes: z.string().nullable() })
  .nullable();

// One booth's part of the shopper's order (05 §6.1): its answer, and its refund when it couldn't hand over.
export const consumerBoothOrderSchema = z.object({
  id: z.uuid(),
  orderNumber: z.string(),
  status: orderStatusSchema,
  shopName: z.string(),
  slug: z.string().nullable(),
  slotLabel: z.string(),
  avatarUrl: z.string().nullable(),
  items: z.array(orderItemSchema),
  subtotal: z.number(),
  ...orderEnd,
  refund: z.object({ amount: z.number(), status: orderRefundStatusSchema }).nullable(),
});
export type ConsumerBoothOrder = z.infer<typeof consumerBoothOrderSchema>;

// The consumer's own order: a market order across booths (01 §5.4, 05 §6.1). Never a vendor's name or phone, or the
// commission. serverTime lets countdowns ignore a wrong phone clock (02 §3.6).
export const consumerOrderSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  status: marketOrderStatusSchema,
  event: z.object({ slug: z.string(), name: z.string() }),
  booths: z.array(consumerBoothOrderSchema),
  // The booths still in it: before payment the accepted (or still waiting) ones, after it the paid ones.
  subtotal: z.number(),
  deliveryFee: z.number(),
  deliveryDistanceKm: z.number(),
  // What is or was charged: subtotal plus the delivery fee.
  total: z.number(),
  currency: z.string(),
  // The address as it was copied at placement. Null after retention.
  dropoff: dropoffSchema,
  cancelReason: z.string().nullable(),
  canceledBy: orderCanceledBySchema.nullable(),
  failReason: z.string().nullable(),
  placedAt: z.string(),
  acceptBy: z.string(),
  paymentOpenedAt: z.string().nullable(),
  ...orderPay,
  // For "Need 5 more minutes?" (02 P7).
  payExtensionMinutes: z.number().int(),
  serverTime: z.string(),
  canCancel: z.boolean(),
  // Awaiting payment, before pay_by, and no payment in progress: Pay (or Try again) works.
  canPay: z.boolean(),
  // The payment record, once payment opens (01 §2.9). inProgress: Maya is
  // still authenticating or processing it, so the items stay held (00 §4).
  payment: z
    .object({ status: orderPaymentStatusSchema, inProgress: z.boolean(), amount: z.number(), method: z.string().nullable(), paidAt: z.string().nullable() })
    .nullable(),
  // What is owed back and what staff have recorded as refunded (05 §4.5).
  refunds: z.object({ due: z.number(), refunded: z.number() }),
  delivery: z.object({ ...orderDelivery, pickedUpAt: z.string().nullable(), deliveredAt: z.string().nullable() }).nullable(),
});
export type ConsumerOrder = z.infer<typeof consumerOrderSchema>;

export const consumerOrdersSchema = z.object({ serverTime: z.string(), orders: z.array(consumerOrderSchema) });
export type ConsumerOrders = z.infer<typeof consumerOrdersSchema>;

// What the vendor sees (01 §5.5, Glenn 2026-11-29): the recipient's first
// name, barangay, city and mobile number. Never the full address.
export const vendorOrderSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  status: orderStatusSchema,
  event: z.object({ id: z.uuid(), slug: z.string(), name: z.string() }),
  slotLabel: z.string(),
  items: z.array(orderItemSchema),
  subtotal: z.number(),
  commissionRate: z.number(),
  commissionAmount: z.number(),
  // Subtotal minus commission: what the vendor would receive. Nothing is paid out.
  vendorAmount: z.number(),
  currency: z.string(),
  recipientFirstName: z.string().nullable(),
  recipientPhone: z.string().nullable(),
  dropoffBarangay: z.string().nullable(),
  dropoffCity: z.string().nullable(),
  ...orderEnd,
  placedAt: z.string(),
  acceptBy: z.string(),
  // From the market order: payment opens once every booth answered (05 §6.2).
  ...orderPay,
  // Accepted, and other booths are still answering: the buyer pays once they have, by paymentOpensBy at the latest.
  waitingForOtherBooths: z.boolean(),
  paymentOpensBy: z.string(),
  // How many booths share the buyer's delivery.
  boothCount: z.number().int(),
  // Paid, and the rider hasn't picked up yet: "Can't hand it over" works.
  canFailHandover: z.boolean(),
  serverTime: z.string(),
  // Each status the order reached, with its time, for the order page.
  history: z.array(z.object({ status: orderStatusSchema, at: z.string() })),
  delivery: z.object(orderDelivery).nullable(),
});
export type VendorOrder = z.infer<typeof vendorOrderSchema>;

export const vendorOrdersQuerySchema = z.object({ view: z.enum(['open', 'done']).default('open') });

export const vendorOrdersSchema = z.object({
  serverTime: z.string(),
  // Placed orders waiting for an answer.
  openCount: z.number().int(),
  // The vendor's markets taking orders right now, for the empty state and
  // for every vendor page to keep watching for orders (01 §5.5).
  orderingNow: z.array(z.object({ eventId: z.uuid(), eventName: z.string(), closesAt: z.string() })),
  // ORDER_PAY_MINUTES, for "Set the items aside until 7:15 PM" before the server has set pay_by (01 §5.5).
  payMinutes: z.number().int(),
  orders: z.array(vendorOrderSchema),
});
export type VendorOrders = z.infer<typeof vendorOrdersSchema>;

export const declineOrderSchema = z
  .object({ reason: orderDeclineReasonSchema, note: optionalLongText(300) })
  .refine((v) => v.reason !== 'other' || Boolean(v.note), { path: ['note'], message: 'Write a note for the customer' });

export const cancelOrderSchema = z.object({ reason: text(300, 'reason').min(1, 'Give a reason') });

// A paid booth order the vendor can't hand over, or staff close as failed (05 §5.3): its goods are refunded.
export const failBoothOrderSchema = z.object({ reason: text(300, 'reason').min(1, 'Give a reason') });

// ─── Refunds (05 §4.5) ─────────────────────────────────────────────────────

export const adminRefundSchema = z.object({
  id: z.uuid(),
  kind: orderRefundKindSchema,
  amount: z.number(),
  status: orderRefundStatusSchema,
  reason: z.string(),
  marketOrderId: z.uuid(),
  marketOrderNumber: z.string(),
  // The booth refunded, or null for the delivery fee or a late payment.
  orderNumber: z.string().nullable(),
  shopName: z.string().nullable(),
  eventName: z.string(),
  consumerName: z.string(),
  paymentMethod: z.string().nullable(),
  createdAt: z.string(),
  refundedAt: z.string().nullable(),
  refundedByName: z.string().nullable(),
  note: z.string().nullable(),
});
export type AdminRefund = z.infer<typeof adminRefundSchema>;

export const adminRefundsQuerySchema = z.object({ view: z.enum(['due', 'refunded']).default('due') });
export const adminRefundsSchema = z.object({ refunds: z.array(adminRefundSchema) });
export type AdminRefunds = z.infer<typeof adminRefundsSchema>;

// Staff's actions that answer with nothing more to show.
export const okResponseSchema = z.object({ ok: z.literal(true) });

// Staff's record that a refund was handled outside the prototype (test mode, no money moves).
export const recordRefundSchema = z.object({ note: text(500, 'note').min(1, 'Say how it was refunded') });

// POST /api/orders/:id/pay: where to send the consumer, Maya's hosted page (01 §5.4).
export const payOrderResponseSchema = z.object({ checkoutUrl: z.string() });
