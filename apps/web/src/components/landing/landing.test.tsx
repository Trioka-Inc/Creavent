import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { card, listingFixture } from "@/components/listing/fixtures"
import { getListing, getPastEvents } from "@/lib/public-api"

import { landingMetadata, landingRoute } from "./landing-route"

vi.mock("@/lib/public-api", () => ({ getListing: vi.fn(), getPastEvents: vi.fn() }))
vi.mock("next/server", () => ({ connection: vi.fn() }))

const upcoming = () => vi.mocked(getListing).mockResolvedValue(listingFixture({ events: [card("Matina Night Flea", "2026-11-14"), card("Lanang Vintage Swap", "2026-11-21")] }))
const none = () => vi.mocked(getListing).mockResolvedValue(listingFixture({ events: [] }))
const past = () =>
  vi.mocked(getPastEvents).mockResolvedValue({
    tags: ["listing"],
    events: [card("Davao Makers Market, November", "2026-11-28", "2026-11-28", { venueName: "Ecoland Trade Hall" }), card("Tagum Weekend Market", "2026-11-28", "2026-11-29", { city: "Tagum City" })],
  })

beforeEach(() => vi.clearAllMocks())

// The landing pages (docs/seo-plan.md, PR 2, mockup SeoLanding).
describe("a landing page with events coming up", () => {
  it("asks the listing for its own type only", async () => {
    upcoming()
    await landingRoute("/flea-markets")
    await landingRoute("/bazaars")
    await landingRoute("/pop-ups")

    expect(vi.mocked(getListing).mock.calls).toEqual([["type=flea-market"], ["type=bazaar"], ["type=pop-up"]])
  })

  it("asks This weekend for the weekend's events", async () => {
    upcoming()
    await landingRoute("/this-weekend")

    expect(getListing).toHaveBeenCalledWith("when=weekend")
  })

  it("shows the event cards right under the heading, and the intro after them", async () => {
    upcoming()
    render(await landingRoute("/flea-markets"))

    const heading = screen.getByRole("heading", { level: 1, name: "Flea markets" })
    const cards = screen.getByRole("region", { name: "Upcoming flea markets" })
    const about = screen.getByRole("region", { name: "About flea markets" })
    expect(within(cards).getByText("2 markets")).toBeInTheDocument()
    expect(within(cards).getByRole("link", { name: "Matina Night Flea" })).toHaveAttribute("href", "/events/matina-night-flea")
    expect(within(cards).getByRole("link", { name: "Lanang Vintage Swap" })).toBeInTheDocument()
    expect(heading.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(cards.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(about).getByText(/Most run on weekends, from late afternoon into the night\. Bring cash and e-wallets \(GCash or Maya\), a tote bag, and time to look around\./)).toBeInTheDocument()
    expect(getPastEvents).not.toHaveBeenCalled()
  })

  it("links to the other landing pages, and to markets looking for vendors", async () => {
    upcoming()
    render(await landingRoute("/bazaars"))

    const types = within(screen.getByRole("navigation", { name: "Market types" })).getAllByRole("link")
    expect(types.map((l) => [l.textContent, l.getAttribute("href"), l.getAttribute("aria-current")])).toEqual([
      ["Flea markets", "/flea-markets", null],
      ["Bazaars", "/bazaars", "page"],
      ["Pop-ups", "/pop-ups", null],
      ["This weekend", "/this-weekend", null],
    ])
    expect(screen.getByRole("link", { name: "See markets looking for vendors" })).toHaveAttribute("href", "/for-vendors")
  })

  it("never says the page is for one city", async () => {
    upcoming()
    for (const path of ["/flea-markets", "/bazaars", "/pop-ups", "/this-weekend"] as const) {
      const { container, unmount } = render(await landingRoute(path))
      const copy = [...container.querySelectorAll("h1, h1 + p, section[aria-labelledby='about-h']")].map((el) => el.textContent).join(" ")
      expect(copy).not.toMatch(/Davao/)
      unmount()
    }
  })
})

describe("a landing page with nothing coming up", () => {
  it("says so, and shows the latest past events of its type, with the intro and links after them", async () => {
    none()
    past()
    render(await landingRoute("/flea-markets"))

    expect(screen.getByRole("status")).toHaveTextContent("No flea markets coming up right now.")
    expect(getPastEvents).toHaveBeenCalledWith("flea-market")
    const list = screen.getByRole("region", { name: "Past flea markets" })
    expect(within(list).getByText("2 most recent")).toBeInTheDocument()
    expect(within(list).getByRole("link", { name: /Davao Makers Market, November/ })).toHaveAttribute("href", "/events/davao-makers-market-november")
    expect(within(list).getByText("2026 · 2 days · Sampaguita Event Grounds, Tagum City")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Upcoming flea markets" })).not.toBeInTheDocument()
    const about = screen.getByRole("region", { name: "About flea markets" })
    expect(list.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole("navigation", { name: "Market types" })).toBeInTheDocument()
  })

  it("shows past events of any type on This weekend", async () => {
    none()
    past()
    render(await landingRoute("/this-weekend"))

    expect(getPastEvents).toHaveBeenCalledWith(undefined)
    expect(screen.getByRole("region", { name: "Recent events" })).toBeInTheDocument()
  })

  it("leaves out the past list when there are no past events either", async () => {
    none()
    vi.mocked(getPastEvents).mockResolvedValue({ tags: ["listing"], events: [] })
    render(await landingRoute("/pop-ups"))

    expect(screen.getByRole("status")).toHaveTextContent("No pop-ups coming up right now. New ones show here as soon as they're announced.")
    expect(screen.queryByRole("region", { name: "Past pop-ups" })).not.toBeInTheDocument()
  })
})

describe("landing page metadata", () => {
  it("titles and describes the page, points to its own address, and shares the default image", async () => {
    upcoming()
    const m = await landingMetadata("/flea-markets")

    expect(m.title).toBe("Flea markets · Creavent")
    expect(m.description).toMatch(/^Upcoming flea markets/)
    expect(m.alternates?.canonical).toBe("/flea-markets")
    expect(m.robots).toBeUndefined()
    expect(m.openGraph).toMatchObject({ title: "Flea markets", images: [{ url: "/opengraph-image" }] })
  })

  it("keeps a page out of search while nothing is coming up", async () => {
    none()

    expect((await landingMetadata("/this-weekend")).robots).toEqual({ index: false })
  })
})
