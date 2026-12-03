import { manilaInstant, manilaParts, type ConsumerBoothOrder, type ConsumerOrder, type MarketVendor, type OrderingStatus, type VendorOrder, type VendorOrders } from "@creavent/shared"

// break-ui datasets for the ordering screens (docs/event-shop/04 §3). Dev only.
// Limits: shop name 60 (shared/onboarding.ts), product name 80, price up to
// ₱99,999.99 and 20 of each (shared/products.ts, orders.ts), at most 20 lines,
// event name 100, landmark 120, address line 200, recipient name 100, decline
// note and cancel reason 300 (shared/addresses.ts, orders.ts).

export const datasets = { demo: "Demo data", worst: "Worst case", empty: "Empty" } as const
export type Dataset = keyof typeof datasets

const DAY = 86_400_000
const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString()
const id = (n: number) => `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`
export const VENDOR = id(900)
export const SLUG = "kalachuchi-weekday-market"
export const VENDOR_SLUG = "lolas-ukay"

type Item = VendorOrder["items"][number]
const item = (n: number, name: string, unitPrice: number, quantity = 1): Item => ({ productId: id(n), name, photoUrl: null, unitPrice, quantity, lineTotal: Math.round(unitPrice * quantity * 100) / 100 })

const demoItems = [item(1, "Denim jacket", 450), item(2, "Vintage tote", 800)]
// 20 lines, the most an order holds, one of them at the top price: over ₱100,000.
const worstItems = [
  item(1, "Hand-woven T'nalak table runner with abaca tassels, 180 cm, natural dyes, signed", 99_999.99),
  item(2, "Kimona-Patadyong-Terno-Set-Barong-Tagalog-Pina-Jusi-Embroidered", 4_250, 20),
  ...Array.from({ length: 18 }, (_, i) => item(3 + i, ["Bag", "Abaca tote", "Woven coin purse, small", "Pandan fan"][i % 4]!, 150 + i * 35, 1 + (i % 3))),
]
const sum = (items: Item[]) => Math.round(items.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100

const shop = { demo: "Lola's Ukay", worst: "Tindahan ni Aling Nena: Preloved Ukay-Ukay at Vintage Finds" }
const eventName = { demo: "Kalachuchi Weekday Market", worst: "Kalachuchi Weekday Market at the Covered Court: Preloved, Crafts, Plants and Coffee, Week 2 of 3" }
const slot = { demo: "K-01 (Covered court)", worst: "Entrance-Left-01, Entrance-Left-02 (Covered court, near the main gate)" }

function vendorOrder(d: "demo" | "worst", n: number, overrides: Partial<VendorOrder> = {}): VendorOrder {
  const items = d === "worst" ? worstItems : demoItems
  const subtotal = sum(items)
  const commission = Math.round(subtotal * 10) / 100
  return {
    id: id(100 + n),
    number: `ORD-${String(40 + n).padStart(4, "0")}`,
    status: "placed",
    event: { id: id(800), slug: SLUG, name: eventName[d] },
    slotLabel: slot[d],
    items,
    subtotal,
    commissionRate: 0.1,
    commissionAmount: commission,
    vendorAmount: Math.round((subtotal - commission) * 100) / 100,
    currency: "PHP",
    recipientFirstName: d === "worst" ? "Aleksandra-Kristine" : "Ana",
    recipientPhone: "+639000000003",
    dropoffBarangay: d === "worst" ? "Leon Garcia, Sr. (Agdao)" : "Buhangin",
    dropoffCity: "Davao City",
    declineReason: null,
    declineNote: null,
    cancelReason: null,
    canceledBy: null,
    placedAt: iso(-60_000),
    acceptBy: iso(4 * 60_000),
    payBy: null,
    payExtendedAt: null,
    paidAt: null,
    waitingForOtherBooths: false,
    paymentOpensBy: iso(4 * 60_000),
    boothCount: 1,
    canFailHandover: false,
    serverTime: iso(0),
    history: [{ status: "placed", at: iso(-60_000) }],
    failReason: null,
    delivery: null,
    ...overrides,
  }
}

// The rider staff typed in (B6). The worst case has a long name and no plate (a courier on foot).
const rider = (d: "demo" | "worst") =>
  d === "worst" ? { riderName: "Jose Maria Esteban Dela Cruz-Villanueva Jr. (Maxim courier, on foot near the covered court)", riderPhone: "+639000000009", vehiclePlate: null } : { riderName: "Juan D.", riderPhone: "+639000000009", vehiclePlate: "ABC 1234" }
const FAIL_REASON = {
  demo: "No rider found",
  worst: "No rider took the booking after three tries in Maxim during the evening rain, and the customer couldn't be reached at the number on the order to arrange another time. Sorry about that.",
}

const acceptedHistory = [{ status: "placed" as const, at: iso(-180_000) }, { status: "accepted" as const, at: iso(-120_000) }]

// Five new orders at once, the first with a second left, and one accepted.
export function inbox(d: Dataset): VendorOrders {
  const now = iso(0)
  const orderingNow = [{ eventId: id(800), eventName: eventName[d === "worst" ? "worst" : "demo"], closesAt: manilaInstant(manilaParts(new Date()).date, "22:30").toISOString() }]
  if (d === "empty") return { serverTime: now, openCount: 0, orderingNow, payMinutes: 10, orders: [] }
  const orders =
    d === "worst"
      ? [
          vendorOrder("worst", 1, { acceptBy: iso(1_000) }),
          ...[2, 3, 4, 5].map((n) => vendorOrder("worst", n, { acceptBy: iso(n * 50_000) })),
          vendorOrder("worst", 6, { status: "accepted", acceptBy: iso(-60_000), payBy: iso(8 * 60_000 + 15 * 60_000), payExtendedAt: iso(-10_000), history: acceptedHistory }),
          vendorOrder("worst", 7, { status: "accepted", acceptBy: iso(-60_000), payBy: iso(-30_000), history: acceptedHistory }),
          vendorOrder("worst", 8, { status: "paid", acceptBy: iso(-60_000), payBy: iso(5 * 60_000), paidAt: iso(-20_000), history: [...acceptedHistory, { status: "paid", at: iso(-20_000) }] }),
        ]
      : [
          vendorOrder("demo", 2),
          vendorOrder("demo", 1, { status: "accepted", acceptBy: iso(-60_000), payBy: iso(8 * 60_000), history: acceptedHistory }),
          vendorOrder("demo", 3, { status: "paid", acceptBy: iso(-60_000), payBy: iso(5 * 60_000), paidAt: iso(-20_000), history: [...acceptedHistory, { status: "paid", at: iso(-20_000) }] }),
        ]
  return { serverTime: now, openCount: orders.filter((o) => o.status === "placed").length, orderingNow, payMinutes: 10, orders }
}

export function vendorOrderFor(d: Dataset, state: string): VendorOrder {
  const v = d === "worst" ? "worst" : "demo"
  const paid = { status: "paid" as const, acceptBy: iso(-600_000), payBy: iso(-60_000), paidAt: iso(-300_000), history: [...acceptedHistory, { status: "paid" as const, at: iso(-300_000) }] }
  const assigned = { ...rider(v), riderAssignedAt: iso(-240_000) }
  if (state === "rider_assigned" || state === "picked_up") return vendorOrder(v, 1, { ...paid, boothCount: 3, canFailHandover: state === "rider_assigned", delivery: { status: state, ...assigned } })
  if (state === "waiting_for_booths") return vendorOrder(v, 1, { status: "accepted", waitingForOtherBooths: true, boothCount: 3, history: acceptedHistory })
  if (state === "completed") return vendorOrder(v, 1, { ...paid, status: "completed", history: [...paid.history, { status: "completed", at: iso(-10_000) }], delivery: { status: "delivered", ...assigned } })
  if (state === "not_delivered") return vendorOrder(v, 1, { ...paid, status: "failed", failReason: FAIL_REASON[v], history: [...paid.history, { status: "failed", at: iso(-10_000) }], delivery: { status: "failed", ...assigned } })
  const note = "Only the blue one is left in your size. We can hold it until 9 PM if you order it again, or swap it for the green one at the same price. Message us at the booth."
  if (state === "declined") return vendorOrder(v, 1, { status: "declined", declineReason: "other", declineNote: d === "worst" ? note + " " + note.slice(0, 120) : "Only the blue one is left." })
  if (state === "canceled") return vendorOrder(v, 1, { status: "canceled", canceledBy: "consumer" })
  if (state === "accepted") return vendorOrder(v, 1, { status: "accepted", payBy: iso(8 * 60_000), history: acceptedHistory })
  return vendorOrder(v, 1, d === "worst" ? { acceptBy: iso(1_000) } : {})
}

// One booth of a market order (05 §6.1). The others in the multi-booth states are short, so the first carries the dataset.
function boothOrder(d: "demo" | "worst", overrides: Partial<ConsumerBoothOrder> = {}): ConsumerBoothOrder {
  const o = vendorOrder(d, 1)
  return { id: o.id, orderNumber: o.number, status: "placed", shopName: shop[d], slug: VENDOR_SLUG, slotLabel: slot[d], avatarUrl: null, items: o.items, subtotal: o.subtotal, declineReason: null, declineNote: null, cancelReason: null, canceledBy: null, failReason: null, refund: null, ...overrides }
}
const others = (status: ConsumerBoothOrder["status"], last: Partial<ConsumerBoothOrder> = {}) => [
  boothOrder("demo", { id: id(201), orderNumber: "ORD-0051", status, shopName: "Thrift Tita", slug: "thrift-tita", slotLabel: "K-02", items: [item(21, "Rattan bag", 300, 2)], subtotal: 600 }),
  boothOrder("demo", { id: id(202), orderNumber: "ORD-0052", status, shopName: "Kape't Kahoy", slug: "kape-t-kahoy", slotLabel: "L-01", items: [item(22, "Wooden tray", 200)], subtotal: 200, ...last }),
]

export function consumerOrder(d: Dataset, state: string): ConsumerOrder {
  const v = d === "worst" ? "worst" : "demo"
  const o = vendorOrder(v, 1)
  const fee = v === "worst" ? 145 : 80
  const one = (status: ConsumerBoothOrder["status"], more: Partial<ConsumerBoothOrder> = {}) => [boothOrder(v, { status, ...more })]
  const base: ConsumerOrder = {
    id: o.id,
    number: `MKT-${o.number.slice(4)}`,
    status: "waiting",
    event: { slug: SLUG, name: eventName[v] },
    booths: one("placed"),
    subtotal: o.subtotal,
    deliveryFee: fee,
    deliveryDistanceKm: v === "worst" ? 14.98 : 6.2,
    total: Math.round((o.subtotal + fee) * 100) / 100,
    currency: "PHP",
    dropoff: {
      label: v === "worst" ? "Lola's house" : "Home",
      recipientName: v === "worst" ? "Aleksandra-Kristine Wiśniewska-Dela Cruz y Montenegro" : "Rina Villanueva",
      phone: "+639000000003",
      addressLine: v === "worst" ? "Unit 1204, Tower 3, The Residences at Lanang Business Park, Km. 7 J.P. Laurel Avenue corner Example Street, Phase 2, Block 14, Lot 22, Purok 5" : "12 Example St",
      landmark: v === "worst" ? "Across the blue sari-sari store with the Coca-Cola sign, beside the green gate, near the Purok 5 chapel and the basketball court" : "Beside the green gate",
      barangay: v === "worst" ? "Leon Garcia, Sr. (Agdao)" : "Matina Crossing",
      city: "Davao City",
      notes: null,
    },
    cancelReason: null,
    canceledBy: null,
    placedAt: o.placedAt,
    acceptBy: d === "worst" ? iso(1_000) : o.acceptBy,
    paymentOpenedAt: null,
    payBy: null,
    payExtendedAt: null,
    paidAt: null,
    payExtensionMinutes: 5,
    serverTime: iso(0),
    canCancel: true,
    canPay: false,
    payment: null,
    refunds: { due: 0, refunded: 0 },
    failReason: null,
    delivery: null,
  }
  const ended = { canCancel: false }
  // The payment states of 02 §3.5.
  const payment = (status: "pending" | "failed" | "paid" | "expired", more: Partial<NonNullable<ConsumerOrder["payment"]>> = {}) => ({ status, inProgress: false, amount: base.total, method: null, paidAt: null, ...more })
  const accepted = { ...base, status: "awaiting_payment" as const, booths: one("accepted"), acceptBy: iso(-120_000), paymentOpenedAt: iso(-12_000), payBy: iso(9 * 60_000 + 48_000), canPay: true, payment: payment("pending") }
  // Several booths (05 §7.2): three booths, one still answering or struck through.
  const many = (first: ConsumerBoothOrder["status"], rest: ConsumerBoothOrder["status"], last: Partial<ConsumerBoothOrder> = {}) => [boothOrder(v, { status: first }), ...others(rest, last)]
  if (state === "multi-waiting") return { ...base, booths: [boothOrder(v, { status: "accepted" }), ...others("placed", { status: "declined", declineReason: "out_of_stock" })] }
  if (state === "multi-pay") {
    const subtotal = o.subtotal + 600
    return { ...accepted, booths: many("accepted", "accepted", { status: "expired" }), subtotal, total: subtotal + fee, payment: payment("pending", { amount: subtotal + fee }) }
  }
  if (state === "multi-none") return { ...base, ...ended, status: "unfulfilled", booths: many("declined", "expired") }
  if (state === "accepted") return accepted
  if (state === "last-minute") return { ...accepted, payBy: iso(48_000) }
  if (state === "extended") return { ...accepted, payBy: iso(4 * 60_000 + 48_000), payExtendedAt: iso(-12_000) }
  if (state === "checking") return accepted
  if (state === "confirming") return { ...accepted, canPay: false, payment: payment("pending", { inProgress: true }) }
  if (state === "failed") return { ...accepted, payBy: iso(4 * 60_000 + 30_000), payment: payment("failed") }
  const paid: ConsumerOrder = { ...accepted, ...ended, status: "paid", booths: one("paid"), canPay: false, paidAt: iso(-60_000), payment: payment("paid", { method: d === "worst" ? "some-new-wallet-type-maya-added" : "paymaya", paidAt: iso(-60_000) }) }
  if (state === "paid") return { ...paid, delivery: { status: "needs_staff", riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: null, pickedUpAt: null, deliveredAt: null } }
  if (state === "multi-booth-failed") {
    return { ...paid, booths: [boothOrder(v, { status: "paid" }), ...others("paid", { status: "failed", failReason: "Sold out", refund: { amount: 200, status: "due" } })], subtotal: o.subtotal + 600, total: o.subtotal + 800 + fee, refunds: { due: 200, refunded: 0 } }
  }
  // The delivery states of 02 §3.5 (B6).
  const delivery = (status: NonNullable<ConsumerOrder["delivery"]>["status"], more: Partial<NonNullable<ConsumerOrder["delivery"]>> = {}) => ({ status, ...rider(v), riderAssignedAt: iso(-240_000), pickedUpAt: null, deliveredAt: null, ...more })
  if (state === "rider_assigned") return { ...paid, delivery: delivery("rider_assigned") }
  if (state === "picked_up") return { ...paid, delivery: delivery("picked_up", { pickedUpAt: iso(-60_000) }) }
  if (state === "delivery_problem") return { ...paid, delivery: delivery("needs_staff") }
  if (state === "completed") return { ...paid, status: "completed", booths: one("completed"), delivery: delivery("delivered", { pickedUpAt: iso(-600_000), deliveredAt: iso(-10_000) }) }
  if (state === "not_delivered") return { ...paid, status: "failed", booths: one("failed"), failReason: FAIL_REASON[v], refunds: { due: paid.total, refunded: 0 }, delivery: delivery("failed") }
  if (state === "payment_expired") return { ...accepted, ...ended, status: "payment_expired", booths: one("payment_expired"), canPay: false, payment: payment("expired") }
  if (state === "declined") return { ...base, ...ended, status: "unfulfilled", booths: one("declined", { declineReason: "out_of_stock", declineNote: vendorOrderFor(d, "declined").declineNote }) }
  if (state === "expired") return { ...base, ...ended, status: "unfulfilled", booths: one("expired") }
  if (state === "canceled") return { ...base, ...ended, status: "canceled", booths: one("canceled"), canceledBy: "vendor", cancelReason: v === "worst" ? "We accepted this by mistake while the booth was busy, and the last one sold at the booth a minute later. Sorry about that: order again tomorrow and we will set one aside for you first thing." : "Accepted by mistake" }
  return base
}

export function orderingStatus(d: Dataset): OrderingStatus {
  const v = d === "worst" ? "worst" : "demo"
  return {
    serverTime: iso(0),
    enabled: true,
    startsAt: manilaInstant(manilaParts(new Date(Date.now() - DAY)).date, "00:00").toISOString(),
    endsAt: manilaInstant(manilaParts(new Date(Date.now() + DAY)).date, "23:59").toISOString(),
    cutoffMinutes: 0,
    acceptMinutes: 5,
    deliveryFeeFrom: 50,
    deliveryCities: ["Davao City"],
    eventName: eventName[v],
    venueName: v === "worst" ? "Kalachuchi Covered Court and Multi-Purpose Hall, Barangay 23-C Poblacion District" : "Kalachuchi Covered Court",
    booths: [{ vendorProfileId: VENDOR, slug: VENDOR_SLUG, shopName: shop[v], slotLabel: slot[v], takingOrders: true }],
  }
}

export function addresses(d: Dataset) {
  if (d === "empty") return []
  const o = consumerOrder(d, "placed").dropoff!
  return [
    { id: id(700), ...o, barangayPsgcCode: "1130700001", latitude: 7.06, longitude: 125.59, plusCode: "6QV73H6R+22", pinSource: "drag", gpsAccuracyM: null, pinConfirmedAt: iso(-DAY), googlePlaceId: null, isDefault: true },
    { id: id(701), ...o, label: "Office", barangayPsgcCode: "1130700002", latitude: 7.1, longitude: 125.63, plusCode: "6QW74JXM+22", pinSource: "drag", gpsAccuracyM: null, pinConfirmedAt: iso(-DAY), googlePlaceId: null, isDefault: false },
  ]
}

export function quote(d: Dataset, lines: { productId: string; quantity: number }[]) {
  const items = (d === "worst" ? worstItems : demoItems).filter((i) => lines.some((l) => l.productId === i.productId))
  const subtotal = sum(items)
  const fee = d === "worst" ? 145 : 80
  return { delivery: { inRange: true, fee, distanceKm: d === "worst" ? 14.98 : 6.2, basis: "formula" }, items, subtotal, total: Math.round((subtotal + fee) * 100) / 100 }
}

export const basketItems = (d: Dataset) => (d === "worst" ? worstItems : demoItems).map((i) => ({ productId: i.productId, name: i.name, price: i.unitPrice, quantity: i.quantity }))
export const shopName = (d: Dataset) => shop[d === "worst" ? "worst" : "demo"]

export const marketEvent = (d: Dataset) => ({ slug: SLUG, name: eventName[d === "worst" ? "worst" : "demo"], status: "announced" as const })
// The booth with every basket item as a product, so the basket bar and card hold the whole basket.
export const marketVendor = (d: Dataset): MarketVendor => ({
  vendorProfileId: VENDOR,
  shopName: shop[d === "worst" ? "worst" : "demo"],
  slug: VENDOR_SLUG,
  avatarUrl: null,
  slotLabel: d === "worst" ? "EL-01, EL-02" : "K-01",
  categories: d === "worst" ? ["Preloved clothing", "Handmade crafts and woven goods", "Bags"] : ["Preloved clothing"],
  products: basketItems(d).map((i) => ({ id: i.productId, name: i.name, description: null, price: i.price, currency: "PHP", categoryName: "Crafts", photoUrls: [], soldOutUntil: null, orderableCategory: true })),
})
