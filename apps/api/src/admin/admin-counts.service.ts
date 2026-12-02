import { Injectable } from '@nestjs/common';
import { marketOrderNumber, type AdminCounts } from '@creavent/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Road km, at the fare research's calibration points (00 §4, Delivery fee). The SQL's CASE below uses the same.
const BANDS = ['Up to 2 km', '2 to 5 km', '5 to 8 km', '8 to 12 km', 'Over 12 km'];

const share = (part: number, whole: number) => (whole === 0 ? null : part / whole);
const cents = (n: number) => Math.round(n * 100) / 100;
const fees = (n: number, fee: number, fare: number) => ({
  deliveries: n,
  averageFee: n ? cents(fee / n) : null,
  averageFare: n ? cents(fare / n) : null,
  averageDifference: n ? cents((fare - fee) / n) : null,
});

// /admin/counts (00 §1, H1 to H5, and H6 from 05 §1; 01 §5.10, where each definition is written out). Admins only (AdminGuard).
// eventId narrows everything to one event, except H5, which is a share of events.
@Injectable()
export class AdminCountsService {
  constructor(private readonly prisma: PrismaService) {}

  async counts(eventId: string | null): Promise<AdminCounts> {
    const at = (column: string) => Prisma.sql`(${eventId}::uuid IS NULL OR ${Prisma.raw(column)} = ${eventId}::uuid)`;
    const [events, views, vendorOrders, [answers], [delivery], [slotPrices], deliveries, bands, [baskets]] = await Promise.all([
      this.prisma.$queryRaw<AdminCounts['events']>`
        SELECT e.id, e.name FROM events e
        WHERE EXISTS (SELECT 1 FROM orders o WHERE o.event_id = e.id) OR EXISTS (SELECT 1 FROM market_view_counts v WHERE v.event_id = e.id)
        ORDER BY e.starts_at DESC NULLS LAST, e.name`,
      // H1: market page visits (product_id null) and product sheets opened, summed over the days.
      this.prisma.$queryRaw<AdminCounts['views']>`
        SELECT e.id AS "eventId", e.name AS "eventName",
          COALESCE(sum(v.count) FILTER (WHERE v.product_id IS NULL), 0)::int AS "marketVisits",
          COALESCE(sum(v.count) FILTER (WHERE v.product_id IS NOT NULL), 0)::int AS "productViews"
        FROM market_view_counts v JOIN events e ON e.id = v.event_id
        WHERE ${at('v.event_id')}
        GROUP BY e.id ORDER BY "marketVisits" DESC, e.name`,
      // H2: every order placed, in any status. Paid: paid_at set (paid, completed or failed). The average order
      // value is the paid orders' goods subtotal, without the delivery fee.
      this.prisma.$queryRaw<AdminCounts['vendorOrders']>`
        SELECT e.id AS "eventId", e.name AS "eventName", vp.shop_name AS "shopName", count(*)::int AS orders,
          (count(*) FILTER (WHERE o.paid_at IS NOT NULL))::int AS "paidOrders",
          round(avg(o.subtotal) FILTER (WHERE o.paid_at IS NOT NULL), 2)::float8 AS "averageOrderValue"
        FROM orders o JOIN events e ON e.id = o.event_id JOIN vendor_profiles vp ON vp.id = o.vendor_profile_id
        WHERE ${at('o.event_id')}
        GROUP BY e.id, vp.id ORDER BY e.name, e.id, orders DESC, vp.shop_name`,
      // H3: orders the vendor accepted or declined, or that expired unanswered (a cancel after accept_by is an
      // expiry, 01 §3.2). Still waiting, or canceled before an answer: not counted. The answer time is placed to
      // accepted or declined.
      this.prisma.$queryRaw<{ accepted: number; declined: number; expired: number; medianAnswerSeconds: number | null }[]>`
        SELECT (count(*) FILTER (WHERE o.accepted_at IS NOT NULL))::int AS accepted,
          (count(*) FILTER (WHERE o.declined_at IS NOT NULL))::int AS declined,
          (count(*) FILTER (WHERE o.expired_at IS NOT NULL))::int AS expired,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM coalesce(o.accepted_at, o.declined_at) - o.placed_at)::float8)
            FILTER (WHERE o.accepted_at IS NOT NULL OR o.declined_at IS NOT NULL) AS "medianAnswerSeconds"
        FROM orders o WHERE ${at('o.event_id')}`,
      // H4: booked (booked_at set) by an API provider and never handed to staff, of all booked. Payment to the
      // latest rider assignment. Failed, of the deliveries that ended delivered or failed.
      this.prisma.$queryRaw<{ booked: number; bookedWithoutStaff: number; medianPaidToRiderSeconds: number | null; ended: number; failed: number }[]>`
        SELECT (count(*) FILTER (WHERE d.booked_at IS NOT NULL))::int AS booked,
          (count(*) FILTER (WHERE d.booked_at IS NOT NULL AND d.provider <> 'staff_maxim'
            AND NOT EXISTS (SELECT 1 FROM delivery_events de WHERE de.delivery_id = d.id AND de.to_status = 'needs_staff')))::int AS "bookedWithoutStaff",
          percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM d.rider_assigned_at - o.paid_at)::float8)
            FILTER (WHERE d.rider_assigned_at IS NOT NULL) AS "medianPaidToRiderSeconds",
          (count(*) FILTER (WHERE d.status IN ('delivered', 'failed')))::int AS ended,
          (count(*) FILTER (WHERE d.status = 'failed'))::int AS failed
        FROM deliveries d JOIN market_orders o ON o.id = d.market_order_id WHERE ${at('o.event_id')}`,
      // H5: organizer events past draft (pop-ups have no slots).
      this.prisma.$queryRaw<{ events: number; approvedVendors: number }[]>`
        SELECT count(*)::int AS events, (count(*) FILTER (WHERE slot_price_visibility = 'approved_vendors'))::int AS "approvedVendors"
        FROM events WHERE organizer_profile_id IS NOT NULL AND status <> 'draft'`,
      // Fee against fare: delivered deliveries (one per market order, 05 §4.1), the fee charged (quote_amount) and what Troika paid (fare_amount).
      this.prisma.$queryRaw<{ number: number; eventName: string; distanceKm: number; fee: number; fare: number }[]>`
        SELECT o.number, e.name AS "eventName", o.delivery_distance_km::float8 AS "distanceKm", d.quote_amount::float8 AS fee, d.fare_amount::float8 AS fare
        FROM deliveries d JOIN market_orders o ON o.id = d.market_order_id JOIN events e ON e.id = o.event_id
        WHERE d.status = 'delivered' AND d.quote_amount IS NOT NULL AND d.fare_amount IS NOT NULL AND ${at('o.event_id')}
        ORDER BY d.delivered_at DESC LIMIT 100`,
      this.prisma.$queryRaw<{ band: number; n: number; fee: number; fare: number }[]>`
        SELECT CASE WHEN o.delivery_distance_km <= 2 THEN 0 WHEN o.delivery_distance_km <= 5 THEN 1 WHEN o.delivery_distance_km <= 8 THEN 2
            WHEN o.delivery_distance_km <= 12 THEN 3 ELSE 4 END AS band,
          count(*)::int AS n, sum(d.quote_amount)::float8 AS fee, sum(d.fare_amount)::float8 AS fare
        FROM deliveries d JOIN market_orders o ON o.id = d.market_order_id
        WHERE d.status = 'delivered' AND d.quote_amount IS NOT NULL AND d.fare_amount IS NOT NULL AND ${at('o.event_id')}
        GROUP BY band`,
      // H6: market orders by how many booths they hold. Paid: paid_at set.
      this.prisma.$queryRaw<{ placed: number; multiBooth: number; averageBooths: number | null; paid: number; paidMultiBooth: number; paidAverageBooths: number | null }[]>`
        SELECT count(*)::int AS placed, (count(*) FILTER (WHERE b.n > 1))::int AS "multiBooth", round(avg(b.n), 2)::float8 AS "averageBooths",
          (count(*) FILTER (WHERE b.paid_at IS NOT NULL))::int AS paid,
          (count(*) FILTER (WHERE b.paid_at IS NOT NULL AND b.n > 1))::int AS "paidMultiBooth",
          round(avg(b.n) FILTER (WHERE b.paid_at IS NOT NULL), 2)::float8 AS "paidAverageBooths"
        FROM (SELECT mo.paid_at, (SELECT count(*) FROM orders o WHERE o.market_order_id = mo.id) AS n FROM market_orders mo WHERE ${at('mo.event_id')}) b`,
    ]);
    const answered = answers!.accepted + answers!.declined + answers!.expired;
    const byBand = BANDS.map((_, i) => bands.find((b) => b.band === i) ?? { n: 0, fee: 0, fare: 0 });
    const sum = (key: 'n' | 'fee' | 'fare') => byBand.reduce((total, b) => total + b[key], 0);
    return {
      events,
      views,
      vendorOrders,
      answers: { ...answers!, acceptanceRate: share(answers!.accepted, answered), expiredShare: share(answers!.expired, answered) },
      delivery: { ...delivery!, withoutStaffShare: share(delivery!.bookedWithoutStaff, delivery!.booked), failedShare: share(delivery!.failed, delivery!.ended) },
      slotPrices: { ...slotPrices!, share: share(slotPrices!.approvedVendors, slotPrices!.events) },
      baskets: { ...baskets!, multiBoothShare: share(baskets!.multiBooth, baskets!.placed), paidMultiBoothShare: share(baskets!.paidMultiBooth, baskets!.paid) },
      fees: {
        deliveries: deliveries.map(({ number, ...d }) => ({ orderNumber: marketOrderNumber(number), ...d })),
        bands: byBand.map((b, i) => ({ label: BANDS[i]!, ...fees(b.n, b.fee, b.fare) })),
        total: fees(sum('n'), sum('fee'), sum('fare')),
      },
    };
  }
}
