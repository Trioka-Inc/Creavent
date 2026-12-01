"use client"

import { formatDay, formatPeso, formatTime, manilaParts, marketDayWindow, type OrderingStatus } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"
import * as React from "react"

import { api } from "./api"
import { useServerNow } from "./server-clock"

// Ordering status is always live (docs/event-shop/00-overview.md §4): the
// market and booth pages read it in the browser, never from the cached page,
// and check the window again every minute. Countdowns aren't shown here, so
// the clock times come from the server's time plus this phone's counting.
export function useOrderingStatus(slug: string | null) {
  const query = useQuery({
    queryKey: ["ordering", slug],
    enabled: slug !== null,
    staleTime: 0,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/events/{slug}/ordering", { params: { path: { slug: slug! } } })
      if (!data) throw new Error(`GET /api/events/${slug}/ordering failed with ${response.status}`)
      return { ...data, receivedAt: Date.now() }
    },
  })
  const now = useServerNow(query.data?.serverTime, query.data?.receivedAt, 30_000)
  const status = query.data
  return { status, now, banner: status ? orderingBanner(status, now) : null, isError: query.isError }
}

export type Banner = { open: boolean; tone: "info" | "success"; text: string }

// The ordering banner (02 P3), worked out from the schedule.
export function orderingBanner(s: OrderingStatus, now: number): Banner {
  const closed = (text: string): Banner => ({ open: false, tone: "info", text })
  if (!s.enabled) return closed("Online ordering is off for this market. Buy at the booths.")
  const window = marketDayWindow({ startsAt: s.startsAt, endsAt: s.endsAt }, new Date(now), s.cutoffMinutes)
  const clock = (d: Date) => formatTime(manilaParts(d).time)
  if (window.open) {
    const delivery = s.deliveryFeeFrom !== null ? `Delivery from ${formatPeso(s.deliveryFeeFrom)} within ${s.deliveryCities.join(" or ")}.` : `Delivery within ${s.deliveryCities.join(" or ")}. The fee depends on your address.`
    return { open: true, tone: "success", text: `Ordering is open until ${clock(window.closesAt)}. ${delivery}` }
  }
  if (!window.nextOpensAt) return closed("Ordering has ended for this market.")
  if (window.reason === "before_opening") return closed(`Ordering opens today, ${clock(window.nextOpensAt)}.`)
  if (window.reason === "after_cutoff") return closed(`Ordering closed for today. It opens again tomorrow, ${clock(window.nextOpensAt)}.`)
  return closed(`Ordering opens ${formatDay(manilaParts(window.nextOpensAt).date)} · ${clock(window.nextOpensAt)}. Browse now and order once the market opens.`)
}

// The market's slug for the tiles and the product sheet under it, so they
// can say "Buy at the booth" for a booth that doesn't take orders right now.
const MarketSlug = React.createContext<string | null>(null)
export const MarketOrdering = ({ slug, children }: { slug: string; children: React.ReactNode }) => <MarketSlug.Provider value={slug}>{children}</MarketSlug.Provider>

export function useMarketOrdering() {
  return useOrderingStatus(React.useContext(MarketSlug))
}

// Whether the booth takes orders: null while the status loads or outside a market page.
export function useBoothTakesOrders(vendorProfileId: string | undefined) {
  const { status } = useMarketOrdering()
  if (!status || !vendorProfileId) return null
  return status.enabled && Boolean(status.booths.find((b) => b.vendorProfileId === vendorProfileId)?.takingOrders)
}

