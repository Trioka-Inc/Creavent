import type { MarketProduct, MarketVendor } from "@creavent/shared"

// view: the Shops list (default) or every item in one grid (B3c).
export type MarketQuery = { category?: string; q?: string; view?: "items" }

// Lower case, without accents or apostrophes, so "lolas" finds "Lola's Ukay".
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’]/g, "")

export const searchWords = (q: string) => fold(q).split(/\s+/).filter(Boolean)

// Every word of the search is somewhere in the text, in any order.
export function hasWords(text: string, words: string[]) {
  const folded = fold(text)
  return words.every((w) => folded.includes(w))
}

// The market's online page filters (docs/event-shop/02 P3): a product matches
// the search when every word is in its name, its category or its shop's
// name. The category chips count the products matching the search, and
// picking one keeps only the vendors with a product in it, with only those
// products. Vendors with listed products come first, in slot order.
export function filterMarket(vendors: MarketVendor[], query: MarketQuery) {
  const words = searchWords(query.q ?? "")
  const matches = (v: MarketVendor, p: MarketProduct) => hasWords(`${p.name} ${p.categoryName} ${v.shopName}`, words)
  const searched = vendors.map((vendor) => ({ vendor, products: vendor.products.filter((p) => matches(vendor, p)) }))
  const names = [...new Set(vendors.flatMap((v) => v.products.map((p) => p.categoryName)))].sort((a, b) => a.localeCompare(b))
  const categories = names.map((name) => ({ name, count: searched.reduce((sum, v) => sum + v.products.filter((p) => p.categoryName === name).length, 0) }))
  const category = query.category && names.includes(query.category) ? query.category : null
  const rows = searched.map((v) => (category ? { ...v, products: v.products.filter((p) => p.categoryName === category) } : v))
  const filtered = category !== null || words.length > 0
  return {
    category,
    categories,
    total: searched.reduce((sum, v) => sum + v.products.length, 0),
    vendors: filtered ? rows.filter((v) => v.products.length > 0) : [...rows.filter((v) => v.products.length > 0), ...rows.filter((v) => v.products.length === 0)],
  }
}

export const marketPath = (slug: string) => `/events/${slug}/shop`
export const boothPath = (slug: string, vendorSlug: string) => `${marketPath(slug)}/${vendorSlug}`

export type ShopSummary = ReturnType<typeof shopSummary>

// What a shop card shows (B3c), so the page doesn't send the shop's products
// to it: the booth photo (the avatar; else the first product photo), and
// whether it sells only food ("Buy at the booth", 00 §4).
export function shopSummary(v: MarketVendor) {
  return {
    vendorProfileId: v.vendorProfileId,
    slug: v.slug,
    shopName: v.shopName,
    slotLabel: v.slotLabel,
    categories: v.categories,
    cover: v.avatarUrl ?? v.products.find((p) => p.photoUrls.length > 0)?.photoUrls[0] ?? null,
    itemCount: v.products.length,
    foodOnly: v.products.length > 0 && v.products.every((p) => !p.orderableCategory),
  }
}
