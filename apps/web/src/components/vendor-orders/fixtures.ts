import type { VendorOrder, VendorOrders } from "@creavent/shared"

let n = 41

export const SERVER_NOW = "2026-12-19T11:02:00.000Z" // Sat, Dec 19 · 7:02 PM in Manila

// A new order at Lola's Ukay, as GET /api/vendor/orders answers it: ORD-0042,
// 1 Denim jacket and 1 Vintage tote, placed now, 5 minutes to answer.
export function vendorOrder(overrides: Partial<VendorOrder> = {}): VendorOrder {
  n += 1
  return {
    id: `e1000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    number: `ORD-${String(n).padStart(4, "0")}`,
    status: "placed",
    event: { id: "a1000000-0000-4000-8000-000000000001", slug: "lanang-holiday-flea", name: "Lanang Holiday Flea" },
    slotLabel: "B-04",
    items: [
      { productId: "d1000000-0000-4000-8000-000000000001", name: "Denim jacket", photoUrl: null, unitPrice: 450, quantity: 1, lineTotal: 450 },
      { productId: "d1000000-0000-4000-8000-000000000002", name: "Vintage tote", photoUrl: null, unitPrice: 800, quantity: 1, lineTotal: 800 },
    ],
    subtotal: 1250,
    commissionRate: 0.1,
    commissionAmount: 125,
    vendorAmount: 1125,
    currency: "PHP",
    recipientFirstName: "Ana",
    recipientPhone: "+639000000003",
    dropoffBarangay: "Buhangin",
    dropoffCity: "Davao City",
    declineReason: null,
    declineNote: null,
    cancelReason: null,
    canceledBy: null,
    placedAt: SERVER_NOW,
    acceptBy: "2026-12-19T11:07:00.000Z",
    payBy: null,
    payExtendedAt: null,
    paidAt: null,
    waitingForOtherBooths: false,
    paymentOpensBy: "2026-12-19T11:07:00.000Z",
    boothCount: 1,
    canFailHandover: false,
    serverTime: SERVER_NOW,
    history: [{ status: "placed", at: SERVER_NOW }],
    failReason: null,
    delivery: null,
    ...overrides,
  }
}

export function inbox(orders: VendorOrder[], overrides: Partial<VendorOrders> = {}): VendorOrders {
  return {
    serverTime: SERVER_NOW,
    openCount: orders.filter((o) => o.status === "placed").length,
    orderingNow: [{ eventId: "a1000000-0000-4000-8000-000000000001", eventName: "Lanang Holiday Flea", closesAt: "2026-12-19T14:00:00.000Z" }],
    payMinutes: 10,
    orders,
    ...overrides,
  }
}
