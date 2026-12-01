import type { PublicEvent } from "@creavent/shared"
import type * as React from "react"

import { NotFoundView } from "@/components/public/not-found-view"
import { CanceledNoticeView, NotPublicView } from "@/components/public/public-event"
import { getMarket, getPublicEvent } from "@/lib/public-api"
import type { MarketQuery } from "@/lib/market"

import { BoothView } from "./booth-view"
import { MarketView } from "./market-view"

// The event's state decides first (docs/event-shop/02 P3, §3.1): Not found, not
// public yet, canceled before or after it was announced. A vendor's pop-up
// has no market page (00 §3); an organizer's event of the Pop-up type has
// none either, which the market data's 404 says.
async function marketEvent(slug: string): Promise<{ view: React.ReactElement } | { event: PublicEvent }> {
  const page = (await getPublicEvent(slug))?.page
  if (!page || (page.view === "public" && page.event.host)) return { view: <NotFoundView what="event" /> }
  if (page.view === "not_public") return { view: <NotPublicView /> }
  if (page.view === "canceled_notice") return { view: <CanceledNoticeView {...page} /> }
  if (page.event.status === "canceled") return { view: <MarketView event={page.event} market={null} query={{}} /> }
  return { event: page.event }
}

// /events/[slug]/shop.
export async function marketRoute(slug: string, query: MarketQuery) {
  const found = await marketEvent(slug)
  if ("view" in found) return found.view
  const market = await getMarket(slug)
  return market ? <MarketView event={found.event} market={market.market} query={query} /> : <NotFoundView what="event" />
}

// /events/[slug]/shop/[vendorSlug]. The booth runs in the browser, so it gets
// only the event's slug, name and status (the ordering banner is for announced markets).
export async function boothRoute(slug: string, vendorSlug: string) {
  const found = await marketEvent(slug)
  if ("view" in found) return found.view
  const market = await getMarket(slug)
  if (!market) return <NotFoundView what="event" />
  // Released, removed or suspended: "This booth isn't at this market." (02 P3).
  return <BoothView event={{ slug: found.event.slug, name: found.event.name, status: found.event.status }} vendor={market.market.vendors.find((v) => v.slug === vendorSlug) ?? null} />
}
