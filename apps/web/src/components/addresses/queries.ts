"use client"

import type { Address } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"

import { api } from "@/lib/api"

export const addressesKey = ["addresses"] as const

// The signed-in user's delivery addresses, the default first.
export function useAddresses() {
  return useQuery({
    queryKey: addressesKey,
    queryFn: async (): Promise<Address[]> => {
      const { data, response } = await api.GET("/api/me/addresses")
      if (!data) throw new Error(`GET /api/me/addresses failed with ${response.status}`)
      return data.addresses
    },
  })
}
