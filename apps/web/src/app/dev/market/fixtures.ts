import type { MarketProduct, MarketVendor, PublicEvent, PublicMarket } from "@creavent/shared"

import { marketFixture, marketProduct as product, marketVendor as vendor } from "@/components/market/fixtures"
import { publicEventFixture } from "@/components/public/fixtures"

// break-ui datasets for the market screens (docs/event-shop/04 §3). Dev only.
// Limits: shop name 60 (shared/onboarding.ts), product name 80 and
// description 500 (shared/products.ts), slot label 20 each (shared/events.ts),
// event name 100, price up to ₱99,999.99.

// Plain shapes in place of photos: no product photos are in the repo yet.
const photo = (hue: number, w = 800, h = 800) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="hsl(${hue} 32% 74%)"/><circle cx="${w / 2}" cy="${h * 0.45}" r="${Math.min(w, h) * 0.24}" fill="hsl(${hue} 28% 56%)"/></svg>`)}`
const later = () => new Date(Date.now() + 6 * 3_600_000).toISOString()

const demoVendors = (): MarketVendor[] => [
  vendor("Paper Bayani", "K-04", []),
  vendor("Lola's Ukay", "K-01", [
    product("Denim jacket", "Preloved clothing", { price: 450, photoUrls: [photo(210), photo(200), photo(190)], description: "Light wash, size M. No stains or tears." }),
    product("Vintage tote", "Preloved clothing", { price: 800, photoUrls: [photo(30)] }),
    product("Corduroy pants", "Preloved clothing", { price: 350, photoUrls: [photo(25)], soldOutUntil: later() }),
    product("Linen button-down", "Preloved clothing", { price: 300 }),
  ], { avatarUrl: photo(340, 1024, 1024) }),
  vendor("Kalye Kicks", "K-02", [
    product("Retro runners, size 8", "Preloved clothing", { price: 1800, photoUrls: [photo(0)] }),
    product("White court sneakers, size 7", "Preloved clothing", { price: 1500, photoUrls: [photo(45)] }),
    product("High-top canvas, size 9", "Preloved clothing", { price: 950, photoUrls: [photo(160)] }),
    product("Trail shoes, size 10", "Preloved clothing", { price: 2200, photoUrls: [photo(120)] }),
  ]),
  vendor("Habi Mindanao", "K-03", [
    product("T'nalak table runner", "Handmade and crafts", { price: 1200, photoUrls: [photo(15)] }),
    product("Woven coin purse", "Handmade and crafts", { price: 250, photoUrls: [photo(330)] }),
    product("Inabel throw", "Handmade and crafts", { price: 2500, photoUrls: [photo(280)] }),
    product("Banig placemats, set of 4", "Handmade and crafts", { price: 600, photoUrls: [photo(60)] }),
    product("Abaca tote", "Handmade and crafts", { price: 900 }),
    product("Pandan fan", "Handmade and crafts", { price: 150, photoUrls: [photo(90)] }),
    product("Rattan coaster set", "Handmade and crafts", { price: 320, photoUrls: [photo(100)] }),
  ]),
  vendor("Kape Dabaw", "K-05", [
    product("Cold brew, 350 ml", "Food and drinks", { price: 120, photoUrls: [photo(25, 600, 800)] }),
    product("Robusta beans, 250 g", "Food and drinks", { price: 380 }),
    product("Cacao tablea, 200 g", "Food and drinks", { price: 220 }),
  ]),
]

const categories = ["Preloved clothing", "Vintage", "Handmade and crafts", "Home and living", "Plants", "Books and comics", "Toys and collectibles", "Beauty and wellness", "Food and drinks", "Accessories and jewelry"]

const worstVendors = (): MarketVendor[] => {
  const soldOut = later()
  return [
    vendor("Tindahan ni Aling Nena: Preloved Ukay-Ukay at Vintage Finds", "Entrance-Left-01, Entrance-Left-02", [
      product("Hand-woven T'nalak table runner with abaca tassels, 180 cm, natural dyes, signed", "Handmade and crafts", {
        price: 99_999.99,
        soldOutUntil: soldOut,
        photoUrls: [photo(15, 600, 1000), photo(40, 1200, 600), "https://files.example/missing-photo.webp", photo(70)],
        description:
          "Woven by a T'boli dream weaver in Lake Sebu over six weeks.\n\nNatural dyes from roots and bark, so each one is a little different. 180 cm long, 30 cm wide, with hand-tied abaca tassels at both ends. Signed on the back with the weaver's name and the year. Hand wash cold, dry flat in the shade. Comes rolled in a banig sleeve, ready for gifting. Message us for bulk orders for weddings and corporate gifts. We ship within Davao City only.",
      }),
      product("Kimona-Patadyong-Terno-Set-Barong-Tagalog-Pina-Jusi-Embroidered", "Vintage", { price: 0.5, soldOutUntil: soldOut }),
      product("Bag", "Accessories and jewelry", { price: 12_500, soldOutUntil: soldOut, photoUrls: ["https://files.example/also-missing.webp"] }),
      product("Mid-century narra side table, needs light restoration, pick up at the booth only", "Home and living", { price: 4_750.5, soldOutUntil: soldOut, photoUrls: [photo(35, 1600, 400)] }),
      product("Succulent trio in clay pots", "Plants", { soldOutUntil: soldOut }),
      product("Komiks bundle, 1985 to 1991, 40 issues", "Books and comics", { soldOutUntil: soldOut }),
      product("Tamiya mini 4WD, sealed", "Toys and collectibles", { soldOutUntil: soldOut }),
    ], { avatarUrl: "https://files.example/missing-avatar.webp" }),
    vendor("Kalye Kicks", "B-04", Array.from({ length: 100 }, (_, i) => product(`Retro runners, size ${(i % 8) + 5}${i % 3 === 0 ? ", worn twice, box included" : ""}`, categories[i % 4]!, { price: 900 + i * 25, photoUrls: i % 5 === 0 ? [] : [photo((i * 37) % 360)], soldOutUntil: i % 7 === 0 ? soldOut : null }))),
    vendor("Kape Dabaw", "F-02", [
      product("Cold brew, 350 ml", "Food and drinks", { price: 120, soldOutUntil: soldOut }),
      product("Sikwate with puto maya, good for two, served hot at the booth from 6 AM", "Food and drinks", { price: 180 }),
    ]),
    vendor("J&J", "A-1", [product("Tote", "Beauty and wellness", { price: 1 })], { categories: [] }),
    vendor("ร้านป้านี 手作り工房 Тётя Нина ✿ 🌺", "Z-99", [product("قلادة من الخرز اليدوية", "Accessories and jewelry", { price: 75 }), product("手作り布バッグ", "Handmade and crafts", { price: 680 })], { slug: "non-latin" }),
    vendor("Paper Bayani", "A-01, A-02, A-03", []),
  ]
}

const eighty = (): MarketVendor[] =>
  Array.from({ length: 80 }, (_, i) =>
    vendor(`${["Lola's", "Tita's", "Kuya's", "Ate's", "Lolo's"][i % 5]} ${["Ukay", "Crafts", "Plants", "Vintage", "Kicks", "Books", "Toys", "Kape"][i % 8]} ${i + 1}`, `${String.fromCharCode(65 + Math.floor(i / 10))}-${String((i % 10) + 1).padStart(2, "0")}`, Array.from({ length: 4 + (i % 9) }, (_, j) => product(`Item ${j + 1} from booth ${i + 1}`, categories[(i + j) % categories.length]!, { price: 150 + j * 50, photoUrls: (i + j) % 4 === 0 ? [] : [photo((i * 29 + j * 11) % 360)] }))),
  )

export const datasets = {
  demo: { label: "Demo data", event: () => publicEventFixture({ name: "Kalachuchi Weekday Market", slug: "kalachuchi-weekday-market", startDate: "2026-11-28", endDate: "2026-12-04", opensAt: "06:00", closesAt: "23:30", venueName: "Kalachuchi Covered Court", shopOnline: true }), vendors: demoVendors },
  worst: {
    label: "Worst case",
    event: () => publicEventFixture({ name: "Pasalubong, Ukay-Ukay at Handmade Christmas Fair sa Lanang: the Big Three-Weekend Holiday Edition", startDate: "2026-12-18", endDate: "2026-12-20", opensAt: "09:30", closesAt: "23:30", venueName: "Sampaguita Event Grounds, Covered Court and Parking Annex", shopOnline: true }),
    vendors: worstVendors,
  },
  eighty: { label: "80 vendors", event: () => publicEventFixture({ shopOnline: true }), vendors: eighty },
  one: { label: "One vendor", event: () => publicEventFixture({ shopOnline: true }), vendors: () => [vendor("Lola's Ukay", "A-03", [product("Denim jacket", "Preloved clothing", { photoUrls: [photo(210)] })])] },
  empty: { label: "No products", event: () => publicEventFixture(), vendors: () => [vendor("Lola's Ukay", "A-03", []), vendor("Paper Bayani", "A-04", [])] },
  canceled: { label: "Canceled", event: () => publicEventFixture({ status: "canceled", vendors: [], canceled: { at: "2026-11-12T02:00:00Z", reason: "Typhoon signal 2 over Davao City. We'll announce a new date soon." } }), vendors: () => [] },
} satisfies Record<string, { label: string; event: () => PublicEvent; vendors: () => MarketVendor[] }>

export type Dataset = keyof typeof datasets

export function load(name: Dataset): { event: PublicEvent; market: PublicMarket | null; first: MarketVendor | undefined; firstProduct: MarketProduct | undefined } {
  const d = datasets[name]
  const event = d.event()
  // Ids by position, so ?product= still matches on the next request.
  const id = (n: number) => `e2000000-0000-4000-8000-${String(n).padStart(12, "0")}`
  const vendors = d.vendors().map((v, i) => ({ ...v, vendorProfileId: id(i * 1000), products: v.products.map((p, j) => ({ ...p, id: id(i * 1000 + j + 1) })) }))
  const first = vendors.find((v) => v.products.length > 0) ?? vendors[0]
  return { event, market: event.status === "canceled" ? null : marketFixture(vendors, { slug: event.slug, name: event.name }), first, firstProduct: first?.products[0] }
}
