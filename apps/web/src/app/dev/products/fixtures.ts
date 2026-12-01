import type { PublicProduct, VendorProduct, VendorProducts } from "@creavent/shared"

// Demo and worst-case data for the products screens (break-ui). Dev only.
const PRELOVED = "c1000000-0000-4000-8000-000000000001"
const CRAFTS = "c1000000-0000-4000-8000-000000000003"
const FOOD = "c1000000-0000-4000-8000-000000000004"
const categories = [
  { id: PRELOVED, name: "Preloved clothing", buyAtBooth: false },
  { id: CRAFTS, name: "Handmade and crafts", buyAtBooth: false },
  { id: FOOD, name: "Food and drinks", buyAtBooth: true },
]
const names: Record<string, string> = { [PRELOVED]: "Preloved clothing", [CRAFTS]: "Handmade and crafts", [FOOD]: "Food and drinks" }

// A square "photo" that needs no storage: a flat colour with a darker band.
const photo = (n: number, hue: number) => ({
  id: `f2000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="hsl(${hue} 30% 70%)"/><rect y="5" width="8" height="3" fill="hsl(${hue} 30% 45%)"/></svg>`)}`,
})

let n = 0
function product(name: string, price: number, categoryId: string, extra: Partial<VendorProduct> & { photoCount?: number } = {}): VendorProduct {
  n += 1
  const { photoCount = 1, ...rest } = extra
  const soldOut = rest.soldOut ?? false
  const isActive = rest.isActive ?? true
  const excluded = categoryId === FOOD
  return {
    id: `d2000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    name,
    description: null,
    price,
    currency: "PHP",
    categoryId,
    categoryName: names[categoryId]!,
    isActive,
    soldOut,
    soldOutUntil: soldOut ? new Date(Date.now() + 6 * 3_600_000).toISOString() : null,
    orderable: isActive && !soldOut && !excluded,
    notOrderableReason: !isActive ? "inactive" : soldOut ? "sold_out" : excluded ? "category_excluded" : null,
    photos: Array.from({ length: photoCount }, (_, i) => photo(n * 10 + i, (n * 47 + i * 30) % 360)),
    sortOrder: n,
    ...rest,
  }
}

const demo: VendorProduct[] = [
  product("Denim jacket", 450, PRELOVED, { description: "Light wash, size M." }),
  product("Vintage tote", 800, PRELOVED),
  product("Corduroy pants", 350, PRELOVED, { soldOut: true }),
]

// Realistic worst cases, spread over the first rows (the longest name the
// schema takes is 80; the highest price ₱99,999.99; up to 4 photos).
const worst: VendorProduct[] = [
  product("Hand-woven T'nalak table runner with abaca fringe and Lake Sebu natural dyes", 99_999.99, CRAFTS, {
    photoCount: 4,
    soldOut: true,
    description:
      "Woven by the T'boli weavers of Lake Sebu over three weeks.\n\nAbaca fibre, natural dyes from bark and roots. 180 cm by 30 cm, with fringe at both ends. Each one is different, so the pattern may vary from the photo. Dry clean only, keep out of direct sun to save the colours, and store rolled, not folded. Ask at the booth for the matching placemats and the longer 240 cm runner we bring on weekends only.".slice(0, 500),
  }),
  product("NIKE-AIRMAX-90-OG-INFRARED-2020-RETRO-SZ10.5-DEADSTOCK-WITH-BOX", 12_345.67, PRELOVED, { photoCount: 0 }),
  product("Ti", 1, PRELOVED),
  product("Cold brew concentrate, 1 litre glass bottle (returnable, ₱20 back)", 380, FOOD, { isActive: false, soldOut: true, photoCount: 0 }),
  product("🌱 Succulent trio in hand-painted clay pots", 250, CRAFTS, { photoCount: 2 }),
  product("Đặng family heirloom áo dài, silk, hand-embroidered", 8_500, PRELOVED),
]

const hundred: VendorProduct[] = Array.from({ length: 100 }, (_, i) =>
  product(`${["Denim jacket", "Vintage tote", "Barong shirt", "Abaca tote", "Woven coin purse"][i % 5]}, no. ${i + 1}`, 150 + i * 37, i % 7 === 0 ? CRAFTS : PRELOVED, { soldOut: i % 9 === 0, isActive: i % 13 !== 0, photoCount: i % 4 })
)

export const datasets = {
  demo: { products: demo, categories, suspended: false, ordersEnabledAt: null },
  worst: { products: worst, categories, suspended: false, ordersEnabledAt: null },
  empty: { products: [], categories, suspended: false, ordersEnabledAt: null },
  one: { products: [demo[0]!], categories, suspended: false, ordersEnabledAt: null },
  hundred: { products: hundred, categories, suspended: false, ordersEnabledAt: null },
} satisfies Record<string, VendorProducts>
export type Dataset = keyof typeof datasets

export const toPublic = (p: VendorProduct): PublicProduct => ({
  id: p.id,
  name: p.name,
  description: p.description,
  price: p.price,
  currency: p.currency,
  categoryName: p.categoryName,
  photoUrls: p.photos.map((x) => x.url),
  soldOutUntil: p.soldOutUntil,
})

export const nudgeEvent = {
  demo: "Lanang Holiday Flea",
  worst: "Pasalubong and Handmade Fair: Kadayawan Festival Edition at Sampaguita Event Grounds",
} as const
