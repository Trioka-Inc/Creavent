import type { PublicEventResponse } from "@creavent/shared"
import { screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getMarket, getPublicEvent } from "@/lib/public-api"
import { renderWithQuery as render } from "@/test-utils"
import { popupEventFixture, publicEventFixture } from "@/components/public/fixtures"

import { marketFixture, marketProduct, marketVendor } from "./fixtures"
import { boothRoute, marketRoute } from "./market-routes"

vi.mock("@/lib/public-api", () => ({ getPublicEvent: vi.fn(), getMarket: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
// The live ordering status stays loading here: ordering/booth-ordering.test.tsx covers it.
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(() => new Promise(() => {})), POST: vi.fn() } }))

const event = publicEventFixture({ shopOnline: true })
const lola = marketVendor("Lola's Ukay", "A-03", [marketProduct("Denim jacket")])
const page = (p: PublicEventResponse["page"]) => vi.mocked(getPublicEvent).mockResolvedValue({ tags: [], page: p })
const market = () => vi.mocked(getMarket).mockResolvedValue({ tags: [], market: marketFixture([lola]) })

beforeEach(() => {
  vi.mocked(getPublicEvent).mockReset()
  vi.mocked(getMarket).mockReset()
})

// /events/[slug]/shop and its booths (docs/event-shop/02 P3, §3.1): the views
// each event state gets, from the cached event page and market data.
describe.each([
  ["the market page", () => marketRoute("matina-night-flea", {})],
  ["a booth", () => boothRoute("matina-night-flea", "lola-s-ukay")],
])("routing %s", (_, route) => {
  it("is Not found for a missing event", async () => {
    vi.mocked(getPublicEvent).mockResolvedValue(null)
    render(await route())

    expect(screen.getByRole("heading", { name: "We can't find this page" })).toBeInTheDocument()
    expect(getMarket).not.toHaveBeenCalled()
  })

  it("says an event only open to vendors isn't public yet", async () => {
    page({ view: "not_public" })
    render(await route())

    expect(screen.getByRole("heading", { name: "This event isn't public yet" })).toBeInTheDocument()
    expect(getMarket).not.toHaveBeenCalled()
  })

  it("shows the notice of an event canceled before it was announced", async () => {
    page({ view: "canceled_notice", name: "Toril Night Market", startDate: null, endDate: null, opensAt: null, closesAt: null, canceled: { at: "2026-11-12T02:00:00Z", reason: null } })
    render(await route())

    expect(screen.getByRole("heading", { name: "Toril Night Market was canceled" })).toBeInTheDocument()
  })

  it("is Not found for a vendor's pop-up", async () => {
    page({ view: "public", event: popupEventFixture() })
    render(await route())

    expect(screen.getByRole("heading", { name: "We can't find this page" })).toBeInTheDocument()
    expect(getMarket).not.toHaveBeenCalled()
  })

  it("is Not found when the market has no page (an organizer's Pop-up type event)", async () => {
    page({ view: "public", event: publicEventFixture({ typeName: "Pop-up" }) })
    vi.mocked(getMarket).mockResolvedValue(null)
    render(await route())

    expect(screen.getByRole("heading", { name: "We can't find this page" })).toBeInTheDocument()
  })

  it("shows a canceled market's notice and no products, without asking for the market", async () => {
    page({ view: "public", event: publicEventFixture({ status: "canceled", vendors: [], canceled: { at: "2026-11-12T02:00:00Z", reason: "Typhoon signal 2." } }) })
    render(await route())

    expect(screen.getByText("This event is canceled.")).toBeInTheDocument()
    expect(screen.queryByText("Denim jacket")).not.toBeInTheDocument()
    expect(getMarket).not.toHaveBeenCalled()
  })
})

describe("routing the market page", () => {
  it("shows the market with the filters from the address", async () => {
    page({ view: "public", event })
    market()
    render(await marketRoute("matina-night-flea", { q: "denim" }))

    expect(screen.getByRole("heading", { level: 1, name: "Matina Night Flea" })).toBeInTheDocument()
    expect(screen.getByRole("article", { name: "Lola's Ukay" })).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: "Search this market" })).toHaveValue("denim")
  })
})

describe("routing a booth", () => {
  it("shows the vendor's booth, sending the browser only the event's slug, name and status", async () => {
    page({ view: "public", event })
    market()
    const ui = await boothRoute("matina-night-flea", "lola-s-ukay")
    render(ui)

    expect(screen.getByRole("heading", { level: 1, name: "Lola's Ukay" })).toBeInTheDocument()
    expect((ui.props as { event: unknown }).event).toEqual({ slug: "matina-night-flea", name: "Matina Night Flea", status: "announced" })
  })

  it("says when the booth isn't at this market", async () => {
    page({ view: "public", event })
    market()
    render(await boothRoute("matina-night-flea", "bulak-studio"))

    expect(screen.getByRole("heading", { name: "This booth isn't at this market." })).toBeInTheDocument()
  })
})
