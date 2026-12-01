import type { AdminDelivery, AdminDeliveryRow, DeliveryStatus } from "@creavent/shared"

import { adminDelivery, deliveries, deliveryRow } from "@/components/admin-deliveries/fixtures"

// break-ui datasets for the staff delivery screens (docs/event-shop/04 §3). Dev only. Limits: shop name 60,
// event name 100, slot labels joined, landmark 120, address line 200, recipient name 100, notes 300, entry
// notes 200, 20 lines of 20, the reason 500, the rider's name 100 (shared/deliveries.ts, addresses.ts).
export const datasets = { demo: "Demo data", worst: "Worst case", empty: "Empty" } as const
export type Dataset = keyof typeof datasets
export const views = ["console", "delivery"] as const
export const states = ["needs_staff", "sent_back", "booked", "rider_assigned", "picked_up", "delivered", "failed"] as const

const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString()
const LONG_REASON =
  "The rider canceled after waiting 20 minutes at Gate 2 because the guard wouldn't let motorcycles into the covered court during the evening program, and Maxim found no other rider nearby. Book again once the program ends, and ask the vendor to bring the order to the gate."

function worst(base: AdminDelivery): AdminDelivery {
  return {
    ...base,
    order: {
      ...base.order,
      shopName: "Tindahan ni Aling Nena: Preloved Ukay-Ukay at Vintage Finds",
      slotLabel: "Entrance-Left-01, Entrance-Left-02 (Covered court, near the main gate)",
      eventName: "Kalachuchi Weekday Market at the Covered Court: Preloved, Crafts, Plants and Coffee, Week 2 of 3",
      subtotal: 199_999.99,
      deliveryFee: 145,
      deliveryDistanceKm: 14.98,
      items: Array.from({ length: 20 }, (_, i) => ({ name: i === 0 ? "Hand-woven T'nalak table runner with abaca tassels, 180 cm, natural dyes, signed" : `Kimona-Patadyong-Terno-Set ${i}`, quantity: 20 })),
    },
    pickup: {
      ...base.pickup!,
      shopName: "Tindahan ni Aling Nena: Preloved Ukay-Ukay at Vintage Finds",
      vendorName: "Maria Aleksandra Kristine Wiśniewska-Dela Cruz y Montenegro",
      slotLabel: "Entrance-Left-01, Entrance-Left-02 (Covered court, near the main gate)",
      venueName: "Kalachuchi Covered Court and Multi-Purpose Hall, Barangay 23-C Poblacion District",
      addressLine: "Km. 7 J.P. Laurel Avenue corner Example Street, beside the old Lanang Business Park gate, across the gas station, Phase 2, Block 14, Lot 22, Purok 5, Sitio Kalachuchi, near the chapel",
      barangay: "Leon Garcia, Sr. (Agdao)",
      // Missing landmark: the venue has none (break-ui).
      landmark: null,
      entryNotes:
        "Riders enter at Gate 2 on the side street, not the main gate. Show the guard the order number. Motorcycles park at the back lot beside the water station; the booth is the third row from the stage, left side.",
    },
    dropoff: {
      ...base.dropoff!,
      recipientName: "Aleksandra-Kristine Wiśniewska-Dela Cruz y Montenegro, care of the security desk",
      addressLine: "Unit 1204, Tower 3, The Residences at Lanang Business Park, Km. 7 J.P. Laurel Avenue corner Example Street, Phase 2, Block 14, Lot 22, Purok 5, beside the big acacia tree past the guardhouse",
      landmark: "Across the blue sari-sari store with the Coca-Cola sign, beside the green gate, near the Purok 5 chapel and the court",
      barangay: "Leon Garcia, Sr. (Agdao)",
      notes:
        "Call when you're at the gate. The doorbell is broken, so text first. If nobody answers, leave it with the guard at the lobby, Kuya Ramon, and take a photo. Please don't leave it outside: it rains here every afternoon. The dog is friendly but loud. Thank you!",
    },
    events: [
      ...base.events,
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `ee100000-0000-4000-8000-00000000010${i}`,
        fromStatus: (i % 2 ? "rider_assigned" : "needs_staff") as DeliveryStatus,
        toStatus: (i % 2 ? "needs_staff" : "booked") as DeliveryStatus,
        actorName: "Maria Aleksandra Kristine Wiśniewska-Dela Cruz y Montenegro",
        note: i % 2 ? LONG_REASON : null,
        createdAt: iso(-(6 - i) * 60_000),
      })),
    ],
  }
}

export function delivery(d: Dataset, state: string): AdminDelivery {
  const base = adminDelivery({
    serverTime: iso(0),
    order: { ...adminDelivery().order, paidAt: iso(-7 * 60_000) },
    events: adminDelivery().events.map((e) => ({ ...e, createdAt: iso(-7 * 60_000) })),
  })
  const data = d === "worst" ? worst(base) : base
  const rider =
    d === "worst"
      ? { riderName: "Jose Maria Esteban Dela Cruz-Villanueva Jr. (Maxim courier, on foot near the covered court)", riderPhone: "+639000000009", vehiclePlate: null }
      : { riderName: "Juan D.", riderPhone: "+639000000009", vehiclePlate: "ABC 1234" }
  const booked = { externalRef: d === "worst" ? "MX-PH-DVO-2026-12-19-000048213-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789" : "MX-48213", fareAmount: d === "worst" ? 99_999.99 : 82.5, bookedAt: iso(-5 * 60_000) }
  if (state === "sent_back") return { ...data, lastError: d === "worst" ? LONG_REASON : "The rider canceled", ...booked, ...rider }
  if (state === "booked") return { ...data, status: "booked", ...booked }
  if (state === "rider_assigned") return { ...data, status: "rider_assigned", ...booked, ...rider, riderAssignedAt: iso(-3 * 60_000) }
  if (state === "picked_up") return { ...data, status: "picked_up", ...booked, ...rider, pickedUpAt: iso(-60_000) }
  if (state === "delivered") return { ...data, status: "delivered", ...booked, ...rider, deliveredAt: iso(-10_000) }
  if (state === "failed") return { ...data, status: "failed", lastError: d === "worst" ? LONG_REASON : "No rider found", failedAt: iso(-10_000), order: { ...data.order, failReason: d === "worst" ? LONG_REASON : "No rider found" } }
  return data
}

export function list(d: Dataset, view: string) {
  if (d === "empty") return { ...deliveries([], { needsStaff: 0, active: 0 }), serverTime: iso(0) }
  const one = delivery(d, "needs_staff")
  const row = (n: number, overrides: Partial<AdminDeliveryRow>, paidMsAgo: number) =>
    deliveryRow(
      { id: `de100000-0000-4000-8000-00000000004${n}`, dropoffBarangay: one.dropoff!.barangay ?? null, ...overrides },
      { id: one.order.id, number: `ORD-004${n}`, paidAt: iso(-paidMsAgo), shopName: one.order.shopName, slotLabel: one.order.slotLabel, eventName: one.order.eventName }
    )
  if (view === "active") {
    const riderName = delivery(d, "rider_assigned").riderName
    const rows = [row(5, { status: "booked" }, 95 * 60_000), row(6, { status: "rider_assigned", riderName }, 15 * 60_000), row(7, { status: "picked_up", riderName }, 9 * 60_000)]
    return { ...deliveries(rows, { needsStaff: 3, active: rows.length }), serverTime: iso(0) }
  }
  const rows = [row(2, { lastError: d === "worst" ? LONG_REASON : "The rider canceled" }, 12 * 60_000), row(3, {}, 4 * 60_000), row(4, {}, 20_000)]
  return { ...deliveries(rows, { needsStaff: rows.length, active: 3 }), serverTime: iso(0) }
}
