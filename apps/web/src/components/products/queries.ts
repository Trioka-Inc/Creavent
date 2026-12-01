"use client"

import type { VendorProducts } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"

import { api } from "@/lib/api"

export const productsKey = ["vendor", "products"] as const

// The vendor's catalog. The product form reads its product from it too:
// there are at most 100 (docs/event-shop/01-data-and-api.md §2.4).
export function useProducts() {
  return useQuery({
    queryKey: productsKey,
    queryFn: async (): Promise<VendorProducts> => {
      const { data, response } = await api.GET("/api/vendor/products")
      if (!data) throw new Error(`GET /api/vendor/products failed with ${response.status}`)
      return data
    },
  })
}
