"use client"

import { formatPeso, type ApplicationSlots } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"

import { api } from "@/lib/api"

// Where prices are private, no slot is picked before approval (docs/event-shop/01 §4.3).
export const PICK_AFTER_APPROVAL = "Pick your preferred slot after you're approved, when you can see prices."

// The event's slots, with prices where this vendor may see them.
export function useApplicationSlots(id: string) {
  return useQuery({
    queryKey: ["application-slots", id],
    queryFn: async (): Promise<ApplicationSlots> => {
      const { data, response } = await api.GET("/api/vendor/applications/{id}/slots", { params: { path: { id } } })
      if (!data) throw new Error(`GET /api/vendor/applications/${id}/slots failed with ${response.status}`)
      return data
    },
  })
}

// A slot pick tile's accessible name: "B-01, open, ₱1,500".
export function slotTileName(label: string, state: string, price?: number | null) {
  return [label, state, price != null ? formatPeso(price) : null].filter(Boolean).join(", ")
}

// What the tile shows: the label with its price under it, as phones have no hover.
export function SlotTileText({ label, price }: { label: string; price?: number | null }) {
  return (
    <span className="flex flex-col items-center leading-4">
      {label}
      {price != null && <span className="font-sans text-[11px] tabular-nums">{formatPeso(price)}</span>}
    </span>
  )
}
