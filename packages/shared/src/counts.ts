import { z } from 'zod';

// H1's view counter and the admin counts page (docs/event-shop/00-overview.md §1; 01-data-and-api.md §2.14,
// §5.2, §5.10). Each metric's exact meaning is in 01 §5.10.

// The market page opened in a browser (no productId), or a product sheet opened on it.
export const marketViewSchema = z.object({ productId: z.uuid().optional() });

export const adminCountsQuerySchema = z.object({ eventId: z.uuid().optional() });

const count = z.number().int();
// 0 to 1, null when there is nothing to divide by.
const share = z.number().nullable();
// Null when there is nothing to take the median of.
const seconds = z.number().nullable();
const pesos = z.number().nullable();

const feeSummarySchema = z.object({ deliveries: count, averageFee: pesos, averageFare: pesos, averageDifference: pesos });

export const adminCountsSchema = z.object({
  // Events with orders or views, for the filter.
  events: z.array(z.object({ id: z.uuid(), name: z.string() })),
  views: z.array(z.object({ eventId: z.uuid(), eventName: z.string(), marketVisits: count, productViews: count })),
  vendorOrders: z.array(z.object({ eventId: z.uuid(), eventName: z.string(), shopName: z.string(), orders: count, paidOrders: count, averageOrderValue: pesos })),
  answers: z.object({ accepted: count, declined: count, expired: count, acceptanceRate: share, expiredShare: share, medianAnswerSeconds: seconds }),
  delivery: z.object({ booked: count, bookedWithoutStaff: count, withoutStaffShare: share, medianPaidToRiderSeconds: seconds, ended: count, failed: count, failedShare: share }),
  slotPrices: z.object({ events: count, approvedVendors: count, share }),
  // H6 (05 §1): market orders, and the share and average booths of those with more than one; the same for paid ones.
  baskets: z.object({
    placed: count,
    multiBooth: count,
    multiBoothShare: share,
    averageBooths: z.number().nullable(),
    paid: count,
    paidMultiBooth: count,
    paidMultiBoothShare: share,
    paidAverageBooths: z.number().nullable(),
  }),
  fees: z.object({
    // The latest 100 delivered.
    deliveries: z.array(z.object({ orderNumber: z.string(), eventName: z.string(), distanceKm: z.number(), fee: z.number(), fare: z.number() })),
    bands: z.array(feeSummarySchema.extend({ label: z.string() })),
    total: feeSummarySchema,
  }),
});
export type AdminCounts = z.infer<typeof adminCountsSchema>;
