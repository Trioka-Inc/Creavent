import type { MarketProduct, MarketVendor, PublicMarket } from "@creavent/shared"

let n = 0
const id = (prefix: string) => `${prefix}000000-0000-4000-8000-${String(++n).padStart(12, "0")}`

// A listed product, as GET /api/public/events/:slug/market answers it.
export function marketProduct(name: string, categoryName = "Preloved clothing", overrides: Partial<MarketProduct> = {}): MarketProduct {
  return {
    id: id("e1"),
    name,
    description: null,
    price: 450,
    currency: "PHP",
    categoryName,
    photoUrls: [],
    soldOutUntil: null,
    orderableCategory: categoryName !== "Food and drinks",
    ...overrides,
  }
}

export function marketVendor(shopName: string, slotLabel: string, products: MarketProduct[], overrides: Partial<MarketVendor> = {}): MarketVendor {
  return {
    vendorProfileId: id("f1"),
    shopName,
    slug: shopName.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, ""),
    avatarUrl: null,
    slotLabel,
    categories: [...new Set(products.map((p) => p.categoryName))],
    products,
    ...overrides,
  }
}

export function marketFixture(vendors: MarketVendor[], overrides: Partial<PublicMarket> = {}): PublicMarket {
  return { eventId: "5e0c7b2a-3f4d-4c8e-9a1b-2c3d4e5f6a7b", slug: "matina-night-flea", name: "Matina Night Flea", status: "announced", vendors, ...overrides }
}
