import { z } from 'zod';
import { text } from './events.js';
import { phoneSchema } from './onboarding.js';

// Deliveries and the staff delivery console (docs/event-shop/01-data-and-api.md
// §2.10, §5.7; 03-payments-and-delivery.md §4).

export const deliveryProviderSchema = z.enum(['staff_maxim', 'grabexpress', 'maxim_business', 'test_courier']);
export type DeliveryProvider = z.infer<typeof deliveryProviderSchema>;

export const deliveryStatusSchema = z.enum(['pending', 'booking', 'booked', 'rider_assigned', 'picked_up', 'delivered', 'needs_staff', 'canceled', 'failed']);
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;

// Needs staff: every staff_maxim delivery waits there until it is booked (00 §4), and a courier's delivery it handed
// to staff. Active: booking or booked and on its way, by staff or by the courier.
export const adminDeliveriesQuerySchema = z.object({ view: z.enum(['needs_staff', 'active']).default('needs_staff') });

// The snapshots copied at placement (01 §9.2), as staff copy them into Maxim. Keys are missing after retention.
const pickupSchema = z.object({
  shopName: z.string(),
  vendorName: z.string().nullish(),
  vendorPhone: z.string().nullish(),
  slotLabel: z.string().nullish(),
  eventName: z.string().nullish(),
  venueName: z.string().nullish(),
  addressLine: z.string().nullish(),
  barangay: z.string().nullish(),
  city: z.string().nullish(),
  landmark: z.string().nullish(),
  plusCode: z.string().nullish(),
  latitude: z.number().nullish(),
  longitude: z.number().nullish(),
  mapsUrl: z.string().nullish(),
  entryNotes: z.string().nullish(),
});
export type DeliveryPickup = z.infer<typeof pickupSchema>;

const dropoffSchema = z.object({
  recipientName: z.string(),
  phone: z.string().nullish(),
  addressLine: z.string().nullish(),
  landmark: z.string().nullish(),
  barangay: z.string().nullish(),
  city: z.string().nullish(),
  latitude: z.number().nullish(),
  longitude: z.number().nullish(),
  plusCode: z.string().nullish(),
  mapsUrl: z.string().nullish(),
  notes: z.string().nullish(),
});
export type DeliveryDropoff = z.infer<typeof dropoffSchema>;

const consoleOrder = { id: z.uuid(), number: z.string(), paidAt: z.string().nullable(), shopName: z.string(), slotLabel: z.string(), eventName: z.string() };

export const adminDeliveryRowSchema = z.object({
  id: z.uuid(),
  status: deliveryStatusSchema,
  provider: deliveryProviderSchema,
  lastError: z.string().nullable(),
  riderName: z.string().nullable(),
  dropoffBarangay: z.string().nullable(),
  order: z.object(consoleOrder),
});
export type AdminDeliveryRow = z.infer<typeof adminDeliveryRowSchema>;

export const adminDeliveriesSchema = z.object({
  serverTime: z.string(),
  counts: z.object({ needsStaff: z.number().int(), active: z.number().int() }),
  deliveries: z.array(adminDeliveryRowSchema),
});
export type AdminDeliveries = z.infer<typeof adminDeliveriesSchema>;

// One delivery with everything staff need to book it in Maxim (03 §4.2) and its log.
export const adminDeliverySchema = z.object({
  id: z.uuid(),
  status: deliveryStatusSchema,
  provider: deliveryProviderSchema,
  externalRef: z.string().nullable(),
  quoteAmount: z.number().nullable(),
  fareAmount: z.number().nullable(),
  riderName: z.string().nullable(),
  riderPhone: z.string().nullable(),
  vehiclePlate: z.string().nullable(),
  lastError: z.string().nullable(),
  bookedAt: z.string().nullable(),
  riderAssignedAt: z.string().nullable(),
  pickedUpAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  failedAt: z.string().nullable(),
  serverTime: z.string(),
  order: z.object({
    ...consoleOrder,
    subtotal: z.number(),
    deliveryFee: z.number(),
    deliveryDistanceKm: z.number(),
    failReason: z.string().nullable(),
    items: z.array(z.object({ name: z.string(), quantity: z.number().int() })),
  }),
  // The venue, from the first booth's snapshot: every booth shares it.
  pickup: pickupSchema.nullable(),
  // Every booth the rider collects from, in slot label order (05 §8.1). A booth that failed is still listed.
  stops: z.array(
    z.object({
      orderId: z.uuid(),
      orderNumber: z.string(),
      status: z.string(),
      shopName: z.string(),
      slotLabel: z.string(),
      vendorName: z.string().nullable(),
      vendorPhone: z.string().nullable(),
      items: z.array(z.object({ name: z.string(), quantity: z.number().int() })),
    }),
  ),
  dropoff: dropoffSchema.nullable(),
  events: z.array(
    z.object({ id: z.uuid(), fromStatus: deliveryStatusSchema.nullable(), toStatus: deliveryStatusSchema.nullable(), actorName: z.string().nullable(), note: z.string().nullable(), createdAt: z.string() }),
  ),
});
export type AdminDelivery = z.infer<typeof adminDeliverySchema>;

// Staff's steps (03 §4.4). `from` is the status the page showed: an action on a delivery that changed since is
// refused (02 P9). Moving on and closing as failed need the reason staff give.
const from = { from: deliveryStatusSchema };
const reason = text(500, 'reason').min(1, 'Give a reason');
export const deliveryStaffActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('book'),
    ...from,
    externalRef: text(60, 'reference').min(1, 'Enter the Maxim booking reference'),
    fareAmount: z
      .number('Enter the fare')
      .min(0.01, 'Enter a fare above ₱0')
      .max(99_999.99, 'Use at most ₱99,999.99')
      // With a tolerance, because 19.99 * 100 is 1998.9999999999998 in floating point.
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most 2 decimals'),
  }),
  z.object({
    action: z.literal('assign_rider'),
    ...from,
    riderName: text(100, 'name').min(1, "Enter the rider's name"),
    riderPhone: phoneSchema,
    // Optional: a courier on foot or on a bicycle has none (03 §4.3).
    vehiclePlate: text(20, 'plate')
      .transform((v) => v.toUpperCase() || null)
      .nullish()
      .transform((v) => v ?? null),
  }),
  z.object({ action: z.literal('pick_up'), ...from }),
  z.object({ action: z.literal('deliver'), ...from }),
  // Back to booking, for example when the rider canceled (03 §4.4 "Rider canceled").
  z.object({ action: z.literal('take_over'), ...from, note: reason }),
  // Close as failed: the delivery, then the order (02 P9).
  z.object({ action: z.literal('fail'), ...from, note: reason }),
  // Book it by hand instead: a courier's delivery that needs staff ends canceled, and a staff_maxim one takes its
  // place in Needs staff (03 §3.6 "Rebook in Maxim").
  z.object({ action: z.literal('rebook'), ...from }),
]);
export type DeliveryStaffAction = z.input<typeof deliveryStaffActionSchema>;
