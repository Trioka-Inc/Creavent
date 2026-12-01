import { afterEach, describe, expect, it, vi } from "vitest"

import { card, listingFixture } from "@/components/listing/fixtures"
import { marketFixture, marketProduct, marketVendor } from "@/components/market/fixtures"
import { getMarket } from "@/lib/public-api"

import { todaysMarkets } from "./shop-today"

vi.mock("@/lib/public-api", () => ({ getMarket: vi.fn() }))

const kalachuchi = card("Kalachuchi Weekday Market", "2026-11-10", "2026-11-16", { shopOnline: true })
const agdao = card("Agdao Flea", "2026-11-12", "2026-11-12", { shopOnline: true })
const listing = listingFixture({ events: [kalachuchi, agdao] })
const lola = marketVendor("Lola's Ukay", "K-01", [marketProduct("Denim jacket")])

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(getMarket).mockReset()
})

// Shop today's data on the home page (B3c), streamed after the listing: one market's data failing or
// hanging never takes the page down; that market is left out.
describe("todaysMarkets", () => {
  it("leaves out a market whose data fails, and keeps the others", async () => {
    vi.mocked(getMarket).mockImplementation(async (slug) => {
      if (slug === "agdao-flea") throw new Error("GET /api/public/events/agdao-flea/market failed with 500")
      return { tags: [], market: marketFixture([lola], { slug }) }
    })

    expect(await todaysMarkets(listing)).toEqual([{ event: kalachuchi, vendors: [lola] }])
  })

  it("waits up to a minute for a cold API, then leaves out a market whose data still hangs", async () => {
    vi.useFakeTimers()
    vi.mocked(getMarket).mockImplementation((slug) => (slug === "agdao-flea" ? new Promise(() => {}) : Promise.resolve({ tags: [], market: marketFixture([lola], { slug }) })))
    let done = false
    const markets = todaysMarkets(listing).finally(() => (done = true))

    await vi.advanceTimersByTimeAsync(59_000)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await markets).toEqual([{ event: kalachuchi, vendors: [lola] }])
  })
})
