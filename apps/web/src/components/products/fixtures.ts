import type { VendorProduct, VendorProducts } from "@creavent/shared"

export const PRELOVED = "c1000000-0000-4000-8000-000000000001"
export const FOOD = "c1000000-0000-4000-8000-000000000004"

let n = 0

// A listed product of Lola's Ukay, as GET /api/vendor/products answers it.
export function product(overrides: Partial<VendorProduct> = {}): VendorProduct {
  n += 1
  return {
    id: `d1000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    name: "Denim jacket",
    description: "Levi's, size M.",
    price: 450,
    currency: "PHP",
    categoryId: PRELOVED,
    categoryName: "Preloved clothing",
    isActive: true,
    soldOut: false,
    soldOutUntil: null,
    orderable: true,
    notOrderableReason: null,
    photos: [],
    sortOrder: n,
    ...overrides,
  }
}

export function catalog(products: VendorProduct[], overrides: Partial<VendorProducts> = {}): VendorProducts {
  return {
    products,
    categories: [
      { id: PRELOVED, name: "Preloved clothing", buyAtBooth: false },
      { id: FOOD, name: "Food and drinks", buyAtBooth: true },
    ],
    suspended: false,
    ordersEnabledAt: null,
    ...overrides,
  }
}
