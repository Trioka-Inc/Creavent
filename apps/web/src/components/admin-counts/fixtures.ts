import type { AdminCounts } from "@creavent/shared"

// GET /api/admin/counts answers for the tests and the dev harness (/dev/counts).
export const KALACHUCHI = "e1000000-0000-4000-8000-000000000001"
export const RIVERSIDE = "e1000000-0000-4000-8000-000000000002"

const noFees = { deliveries: 0, averageFee: null, averageFare: null, averageDifference: null }
const bands = ["Up to 2 km", "2 to 5 km", "5 to 8 km", "8 to 12 km", "Over 12 km"]

export const emptyCounts: AdminCounts = {
  events: [],
  views: [],
  vendorOrders: [],
  answers: { accepted: 0, declined: 0, expired: 0, acceptanceRate: null, expiredShare: null, medianAnswerSeconds: null },
  delivery: { booked: 0, bookedWithoutStaff: 0, withoutStaffShare: null, medianPaidToRiderSeconds: null, ended: 0, failed: 0, failedShare: null },
  slotPrices: { events: 0, approvedVendors: 0, share: null },
  baskets: { placed: 0, multiBooth: 0, multiBoothShare: null, averageBooths: null, paid: 0, paidMultiBooth: 0, paidMultiBoothShare: null, paidAverageBooths: null },
  fees: { deliveries: [], bands: bands.map((label) => ({ label, ...noFees })), total: noFees },
}

// Two markets: what the API's integration test works out (counts.int-spec.ts).
export const demoCounts: AdminCounts = {
  events: [
    { id: KALACHUCHI, name: "Kalachuchi Weekday Market" },
    { id: RIVERSIDE, name: "Riverside Night Market" },
  ],
  views: [
    { eventId: KALACHUCHI, eventName: "Kalachuchi Weekday Market", marketVisits: 1250, productViews: 3410 },
    { eventId: RIVERSIDE, eventName: "Riverside Night Market", marketVisits: 1, productViews: 0 },
  ],
  vendorOrders: [
    { eventId: KALACHUCHI, eventName: "Kalachuchi Weekday Market", shopName: "Lola's Ukay", orders: 7, paidOrders: 3, averageOrderValue: 1116.67 },
    { eventId: RIVERSIDE, eventName: "Riverside Night Market", shopName: "Kalye Kicks", orders: 1, paidOrders: 0, averageOrderValue: null },
  ],
  answers: { accepted: 4, declined: 1, expired: 1, acceptanceRate: 4 / 6, expiredShare: 1 / 6, medianAnswerSeconds: 90 },
  delivery: { booked: 4, bookedWithoutStaff: 0, withoutStaffShare: 0, medianPaidToRiderSeconds: 450, ended: 3, failed: 1, failedShare: 1 / 3 },
  slotPrices: { events: 2, approvedVendors: 1, share: 0.5 },
  baskets: { placed: 8, multiBooth: 2, multiBoothShare: 0.25, averageBooths: 1.38, paid: 4, paidMultiBooth: 1, paidMultiBoothShare: 0.25, paidAverageBooths: 1.5 },
  fees: {
    deliveries: [
      { orderNumber: "ORD-0008", eventName: "Riverside Night Market", distanceKm: 1.5, fee: 50, fare: 45 },
      { orderNumber: "ORD-0001", eventName: "Kalachuchi Weekday Market", distanceKm: 3.46, fee: 65, fare: 82.5 },
    ],
    bands: [
      { label: "Up to 2 km", deliveries: 1, averageFee: 50, averageFare: 45, averageDifference: -5 },
      { label: "2 to 5 km", deliveries: 1, averageFee: 65, averageFare: 82.5, averageDifference: 17.5 },
      ...bands.slice(2).map((label) => ({ label, ...noFees })),
    ],
    total: { deliveries: 2, averageFee: 57.5, averageFare: 63.75, averageDifference: 6.25 },
  },
}

const long = "Kalachuchi Weekday Market at the Covered Court Beside the Old Barangay Hall, Third Weekend Special Edition"
const unbroken = "TahiTahiPHHandmadeBagsAndPouchesFromMindanaoWeaversCooperativeOfficialShop"

// break-ui: long and unbroken names, huge counts and money, 100 deliveries.
export const worstCounts: AdminCounts = {
  events: [{ id: KALACHUCHI, name: long }, ...Array.from({ length: 30 }, (_, i) => ({ id: `e1000000-0000-4000-8000-${String(i + 10).padStart(12, "0")}`, name: `${unbroken} ${i}` }))],
  views: [
    { eventId: KALACHUCHI, eventName: long, marketVisits: 2_147_483_000, productViews: 999_999_999 },
    { eventId: RIVERSIDE, eventName: unbroken, marketVisits: 0, productViews: 12 },
  ],
  vendorOrders: Array.from({ length: 12 }, (_, i) => ({
    eventId: KALACHUCHI,
    eventName: i % 2 ? long : unbroken,
    shopName: i % 2 ? unbroken : "Ñ",
    orders: 1_000_000 + i,
    paidOrders: 999_999,
    averageOrderValue: 99_999_999.99,
  })),
  answers: { accepted: 1_234_567, declined: 7, expired: 100_000, acceptanceRate: 0.92549, expiredShare: 0.0749, medianAnswerSeconds: 359_999 },
  delivery: { booked: 1_000_000, bookedWithoutStaff: 0, withoutStaffShare: 0, medianPaidToRiderSeconds: 86_399, ended: 999_999, failed: 999_998, failedShare: 0.999999 },
  slotPrices: { events: 100_000, approvedVendors: 99_999, share: 0.99999 },
  baskets: { placed: 1_000_000, multiBooth: 999_999, multiBoothShare: 0.999999, averageBooths: 12.34, paid: 999_999, paidMultiBooth: 999_998, paidMultiBoothShare: 0.999999, paidAverageBooths: 12.35 },
  fees: {
    deliveries: Array.from({ length: 100 }, (_, i) => ({ orderNumber: `ORD-${String(100_000 + i)}`, eventName: i % 2 ? long : unbroken, distanceKm: 14.99, fee: 145, fare: 99_999.5 })),
    bands: bands.map((label) => ({ label, deliveries: 999_999, averageFee: 99_999.99, averageFare: 1_000_000, averageDifference: -99_999.99 })),
    total: { deliveries: 4_999_995, averageFee: 99_999.99, averageFare: 1_000_000, averageDifference: 900_000.01 },
  },
}
