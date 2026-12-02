import type { AdminDeliveries, AdminDelivery, AdminDeliveryRow } from "@creavent/shared"

// A paid staff_maxim delivery waiting for staff, as GET /api/admin/deliveries/:id answers it: ORD-0042 from
// Lola's Ukay to Matina Crossing, paid 2 minutes before SERVER_NOW. Used by the tests and the dev harness.
export const SERVER_NOW = "2026-12-19T11:11:00.000Z" // Sat, Dec 19 · 7:11 PM in Manila
export const DELIVERY_ID = "de100000-0000-4000-8000-000000000042"

// One booth the rider collects from (05 §7.4): Lola's Ukay's ORD-0042 unless told otherwise.
export function stop(overrides: Partial<AdminDelivery["stops"][number]> = {}): AdminDelivery["stops"][number] {
  return {
    orderId: "0b100000-0000-4000-8000-000000000042",
    orderNumber: "ORD-0042",
    status: "paid",
    shopName: "Lola's Ukay",
    slotLabel: "K-01 (Covered court)",
    vendorName: "Lola Reyes",
    vendorPhone: "+639000000001",
    items: [
      { name: "Denim jacket", quantity: 1 },
      { name: "Vintage tote", quantity: 2 },
    ],
    ...overrides,
  }
}

export function adminDelivery(overrides: Partial<AdminDelivery> = {}): AdminDelivery {
  return {
    id: DELIVERY_ID,
    status: "needs_staff",
    provider: "staff_maxim",
    externalRef: null,
    quoteAmount: 65,
    fareAmount: null,
    riderName: null,
    riderPhone: null,
    vehiclePlate: null,
    lastError: null,
    bookedAt: null,
    riderAssignedAt: null,
    pickedUpAt: null,
    deliveredAt: null,
    failedAt: null,
    serverTime: SERVER_NOW,
    order: {
      id: "0d100000-0000-4000-8000-000000000042",
      number: "ORD-0042",
      paidAt: "2026-12-19T11:09:00.000Z",
      shopName: "Lola's Ukay",
      slotLabel: "K-01 (Covered court)",
      eventName: "Kalachuchi Weekday Market",
      subtotal: 1250,
      deliveryFee: 65,
      deliveryDistanceKm: 3.46,
      failReason: null,
      items: [
        { name: "Denim jacket", quantity: 1 },
        { name: "Vintage tote", quantity: 2 },
      ],
    },
    pickup: {
      shopName: "Lola's Ukay",
      vendorName: "Lola Reyes",
      vendorPhone: "+639000000001",
      slotLabel: "K-01 (Covered court)",
      eventName: "Kalachuchi Weekday Market",
      venueName: "Kalachuchi Covered Court",
      addressLine: "12 Example St",
      barangay: "Poblacion District",
      city: "Davao City",
      landmark: "Beside the covered court's main gate",
      plusCode: "6QV74JCF+22",
      latitude: 7.07,
      longitude: 125.61,
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=7.07%2C125.61",
      entryNotes: "Riders enter at Gate 2",
    },
    stops: [stop()],
    dropoff: {
      recipientName: "Rina Villanueva",
      phone: "+639000000003",
      addressLine: "4 Purok Road",
      landmark: "Beside the green gate",
      barangay: "Matina Crossing",
      city: "Davao City",
      latitude: 7.06,
      longitude: 125.59,
      plusCode: "6QV73H6R+22",
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=7.06%2C125.59",
      notes: "Call when you're at the gate",
    },
    events: [
      { id: "ee100000-0000-4000-8000-000000000001", fromStatus: null, toStatus: "pending", actorName: null, note: "Created on payment", createdAt: "2026-12-19T11:09:00.000Z" },
      { id: "ee100000-0000-4000-8000-000000000002", fromStatus: "pending", toStatus: "needs_staff", actorName: null, note: null, createdAt: "2026-12-19T11:09:00.000Z" },
    ],
    ...overrides,
  }
}

export function deliveryRow(overrides: Partial<AdminDeliveryRow> = {}, order: Partial<AdminDeliveryRow["order"]> = {}): AdminDeliveryRow {
  const d = adminDelivery()
  return {
    id: d.id,
    status: "needs_staff",
    provider: "staff_maxim",
    lastError: null,
    riderName: null,
    dropoffBarangay: "Matina Crossing",
    order: { id: d.order.id, number: d.order.number, paidAt: d.order.paidAt, shopName: d.order.shopName, slotLabel: d.order.slotLabel, eventName: d.order.eventName, ...order },
    ...overrides,
  }
}

export function deliveries(rows: AdminDeliveryRow[], counts: Partial<AdminDeliveries["counts"]> = {}): AdminDeliveries {
  return { serverTime: SERVER_NOW, counts: { needsStaff: rows.length, active: 0, ...counts }, deliveries: rows }
}
