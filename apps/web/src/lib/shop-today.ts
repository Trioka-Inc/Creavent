import type { Listing, ListingCard, MarketVendor } from "@creavent/shared"

import { shopsToday } from "./listing"
import { getMarket } from "./public-api"

export type TodayMarket = { event: ListingCard; vendors: MarketVendor[] }

// Shop today on the home page (B3c): each market running today with its shops,
// from the cached market data. The page streams it after the listing, so it
// can wait out a cold API (Render's free plan wakes in under a minute); a
// market whose data fails, or still hangs after a minute, is left out.
export async function todaysMarkets(listing: Listing): Promise<TodayMarket[]> {
  const marketOf = (slug: string) => Promise.race([getMarket(slug), new Promise<null>((resolve) => setTimeout(resolve, 60_000, null))]).catch(() => null)
  const markets = await Promise.all(shopsToday(listing).map(async (event) => ({ event, market: await marketOf(event.slug) })))
  return markets.flatMap(({ event, market }) => (market ? [{ event, vendors: market.market.vendors }] : []))
}
