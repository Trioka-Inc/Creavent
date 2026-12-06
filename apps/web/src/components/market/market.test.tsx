import { fireEvent, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { StrictMode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { publicEventFixture } from "@/components/public/fixtures"
import { api } from "@/lib/api"
import { renderWithQuery as render } from "@/test-utils"

import { BoothView } from "./booth-view"
import { marketFixture, marketProduct, marketVendor } from "./fixtures"
import { MarketSkeleton, MarketView } from "./market-view"

let search = new URLSearchParams()
vi.mock("next/navigation", () => ({ useSearchParams: () => search }))
// The live ordering status stays loading here: ordering-booth.test.tsx covers it.
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(() => new Promise(() => {})), POST: vi.fn() } }))

const event = publicEventFixture({ shopOnline: true })
const soon = () => new Date(Date.now() + 3_600_000).toISOString()

const lola = marketVendor("Lola's Ukay", "A-03", [
  marketProduct("Denim jacket", "Preloved clothing", { price: 450, photoUrls: ["https://files.test/jacket.webp"] }),
  marketProduct("Corduroy pants", "Preloved clothing", { soldOutUntil: soon() }),
  marketProduct("Vintage tote", "Bags", { price: 800, soldOutUntil: new Date(Date.now() - 1000).toISOString() }),
])
const kape = marketVendor("Kape Dabaw", "B-02", [marketProduct("Cold brew", "Food and drinks", { price: 120 })])
const paper = marketVendor("Paper Bayani", "A-01", [])
const many = marketVendor("Kalye Kicks", "B-04", Array.from({ length: 9 }, (_, i) => marketProduct(`Sneakers ${i + 1}`)))

const card = (name: string) => screen.getByRole("article", { name })

// H1's view counter (docs/event-shop/01-data-and-api.md §5.2), sent from the browser.
const VIEWS = "/api/public/events/{slug}/market/views"
const viewed = (body: object) => [VIEWS, { params: { path: { slug: "matina-night-flea" } }, body }]

describe("MarketView", () => {
  it("shows the market's date, name, schedule and venue, with a way back to the event", () => {
    render(<MarketView event={event} market={marketFixture([lola])} query={{}} />)

    expect(screen.getByRole("heading", { level: 1, name: "Matina Night Flea" })).toBeInTheDocument()
    expect(screen.getByText("Sat, Nov 14 · 5 PM to 11 PM")).toBeInTheDocument()
    expect(screen.getByText("Sampaguita Event Grounds, Davao City")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Event details" })).toHaveAttribute("href", "/events/matina-night-flea")
  })

  it("shows each shop as a card with its booth photo, booth number, categories and item count, opening the booth", () => {
    const withPhoto = { ...lola, avatarUrl: "https://files.test/lola-booth.webp" }
    render(<MarketView event={event} market={marketFixture([withPhoto])} query={{}} />)

    const shop = card("Lola's Ukay")
    const link = within(shop).getByRole("link", { name: /Lola's Ukay/ })
    expect(link).toHaveAttribute("href", "/events/matina-night-flea/shop/lola-s-ukay")
    // The shop's name comes first, so the link reads as the shop.
    expect(link).toHaveAccessibleName(/^Lola's Ukay/)
    expect(within(shop).getByText("A-03")).toHaveClass("font-mono")
    expect(within(shop).getByText("Booth")).toHaveClass("sr-only")
    expect(within(shop).getByText("Preloved clothing, Bags")).toBeInTheDocument()
    expect(within(shop).getByText("3 items")).toBeInTheDocument()
    // The booth photo, decorative (the name labels the link) and lazy.
    const photo = shop.querySelector("img")!
    expect(photo).toHaveAttribute("src", "https://files.test/lola-booth.webp")
    expect(photo).toHaveAttribute("alt", "")
    expect(photo).toHaveAttribute("loading", "lazy")
    // No product rows: the Items view lists the products.
    expect(within(shop).queryByText("Denim jacket")).not.toBeInTheDocument()
  })

  it("shows the first product photo when a shop has no booth photo", () => {
    render(<MarketView event={event} market={marketFixture([lola])} query={{}} />)

    expect(card("Lola's Ukay").querySelector("img")).toHaveAttribute("src", "https://files.test/jacket.webp")
  })

  it("marks a shop that only sells food Buy at the booth", () => {
    render(<MarketView event={event} market={marketFixture([lola, kape])} query={{}} />)

    expect(within(card("Kape Dabaw")).getByText("Buy at the booth")).toBeInTheDocument()
    expect(within(card("Kape Dabaw")).getByText("1 item")).toBeInTheDocument()
    expect(within(card("Lola's Ukay")).queryByText("Buy at the booth")).not.toBeInTheDocument()
  })

  it("lists shops without products last", () => {
    render(<MarketView event={event} market={marketFixture([paper, many])} query={{}} />)

    expect(within(card("Paper Bayani")).getByText("No products listed yet. Find them at A-01.")).toBeInTheDocument()
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["Kalye Kicks", "Paper Bayani"])
  })

  it("switches between shops and items, with their counts", () => {
    render(<MarketView event={event} market={marketFixture([lola, kape, paper])} query={{}} />)

    const show = screen.getByRole("navigation", { name: "Show" })
    expect(within(show).getByRole("link", { name: "Shops 3" })).toHaveAttribute("aria-current", "page")
    expect(within(show).getByRole("link", { name: "Items 4" })).toHaveAttribute("href", "/events/matina-night-flea/shop?view=items")
    for (const link of within(show).getAllByRole("link")) expect(link).toHaveClass("h-11")
  })

  it("lists every item with its photo, price and shop, each opening in its booth", () => {
    render(<MarketView event={event} market={marketFixture([lola, kape])} query={{ view: "items" }} />)

    expect(within(screen.getByRole("navigation", { name: "Show" })).getByRole("link", { name: "Items 4" })).toHaveAttribute("aria-current", "page")
    expect(screen.queryByRole("article")).not.toBeInTheDocument()
    const jacket = screen.getByRole("link", { name: /Denim jacket/ })
    expect(jacket).toHaveAttribute("href", `/events/matina-night-flea/shop/lola-s-ukay?product=${lola.products[0]!.id}`)
    expect(within(jacket).getByText("₱450")).toBeInTheDocument()
    expect(within(jacket).getByText("Lola's Ukay")).toBeInTheDocument()
    // Decorative (the name labels the link), lazy, and square so its space is kept while it loads.
    expect(jacket.querySelector("img")).toHaveAttribute("loading", "lazy")
    expect(jacket.querySelector("img")).toHaveClass("aspect-square")
    expect(within(screen.getByRole("link", { name: /Cold brew/ })).getByText("Kape Dabaw")).toBeInTheDocument()
  })

  it("shows the placeholder when a photo fails to load", () => {
    render(<MarketView event={event} market={marketFixture([lola])} query={{ view: "items" }} />)
    const jacket = () => screen.getByRole("link", { name: /Denim jacket/ })

    fireEvent.error(jacket().querySelector("img")!)

    expect(jacket().querySelector("img")).toBeNull()
  })

  it("marks food Buy at the booth, and Sold out today only while it lasts", async () => {
    render(<MarketView event={event} market={marketFixture([lola, kape])} query={{ view: "items" }} />)

    expect(within(screen.getByRole("link", { name: /Cold brew/ })).getByText("Buy at the booth")).toBeInTheDocument()
    expect(within(screen.getByRole("link", { name: /Denim jacket/ })).queryByText("Buy at the booth")).not.toBeInTheDocument()
    expect(await within(screen.getByRole("link", { name: /Corduroy pants/ })).findByText("Sold out today")).toBeInTheDocument()
    expect(within(screen.getByRole("link", { name: /Vintage tote/ })).queryByText("Sold out today")).not.toBeInTheDocument()
  })

  it("keeps the items view when searching or picking a category", () => {
    render(<MarketView event={event} market={marketFixture([lola, kape])} query={{ view: "items", q: "brew" }} />)

    expect(screen.getAllByRole("link", { name: /Cold brew|Denim jacket/ })).toHaveLength(1)
    const form = screen.getByRole("search")
    expect(form.querySelector('input[name="view"]')).toHaveValue("items")
    expect(within(screen.getByRole("group", { name: "Filter by category" })).getByRole("link", { name: "Food and drinks 1" })).toHaveAttribute(
      "href",
      "/events/matina-night-flea/shop?category=Food+and+drinks&q=brew&view=items"
    )
  })

  it("filters by category with counted chips, and searches the market", () => {
    render(<MarketView event={event} market={marketFixture([lola, kape])} query={{ category: "Bags" }} />)

    const chips = screen.getByRole("group", { name: "Filter by category" })
    expect(within(chips).getByRole("link", { name: "All 4" })).toHaveAttribute("href", "/events/matina-night-flea/shop")
    expect(within(chips).getByRole("link", { name: "Bags 1" })).toHaveAttribute("aria-current", "page")
    // 44 px tall at every width (brief §13), not the listing's 40 px from 760 px.
    for (const chip of within(chips).getAllByRole("link")) expect(chip).toHaveClass("h-11", "md:h-11")
    expect(within(chips).getByRole("link", { name: "Food and drinks 1" })).toHaveAttribute("href", "/events/matina-night-flea/shop?category=Food+and+drinks")
    expect(screen.getAllByRole("article")).toHaveLength(1)
    expect(within(card("Lola's Ukay")).getByText("3 items")).toBeInTheDocument()
    const searchBox = screen.getByRole("searchbox", { name: "Search this market" })
    expect(searchBox.closest("form")).toHaveAttribute("action", "/events/matina-night-flea/shop")
  })

  it("says when the search finds nothing, with a way to clear it", () => {
    render(<MarketView event={event} market={marketFixture([lola])} query={{ q: "bike" }} />)

    expect(screen.getByText("Nothing matches “bike”.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Clear search" })).toHaveAttribute("href", "/events/matina-night-flea/shop")
  })

  it("says when no vendor has listed products yet", () => {
    render(<MarketView event={event} market={marketFixture([paper])} query={{}} />)

    expect(screen.getByText("No products listed yet. Vendors may add some before the market.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See the event" })).toHaveAttribute("href", "/events/matina-night-flea")
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
  })

  it("shows a canceled market's notice and no products", () => {
    const canceled = publicEventFixture({ status: "canceled", canceled: { at: "2026-11-12T02:00:00Z", reason: "Typhoon signal 2." }, vendors: [] })
    render(<MarketView event={canceled} market={null} query={{}} />)

    expect(screen.getByText("This event is canceled.")).toBeInTheDocument()
    expect(screen.getByText("Typhoon signal 2.")).toBeInTheDocument()
    expect(screen.queryByRole("article")).not.toBeInTheDocument()
  })

  // Development renders effects twice (StrictMode); still one count.
  it("counts one visit when the market page opens, and none for a canceled market", () => {
    vi.mocked(api.POST).mockClear()
    const { unmount } = render(
      <StrictMode>
        <MarketView event={event} market={marketFixture([lola])} query={{}} />
      </StrictMode>
    )
    expect(vi.mocked(api.POST).mock.calls).toEqual([viewed({})])
    unmount()

    render(<MarketView event={publicEventFixture({ status: "canceled" })} market={null} query={{}} />)
    expect(api.POST).toHaveBeenCalledTimes(1)
  })

  it("says an ended market has ended, and still shows what was sold", () => {
    render(<MarketView event={publicEventFixture({ status: "completed" })} market={marketFixture([lola], { status: "completed" })} query={{}} />)

    expect(screen.getByText("This market has ended.")).toBeInTheDocument()
    expect(card("Lola's Ukay")).toBeInTheDocument()
  })
})

describe("BoothView", () => {
  beforeEach(() => {
    search = new URLSearchParams()
  })

  it("shows the shop with its booth, categories, page link and products", () => {
    render(<BoothView event={event} vendor={lola} />)

    expect(screen.getByRole("heading", { level: 1, name: "Lola's Ukay" })).toBeInTheDocument()
    expect(screen.getByText("A-03")).toHaveClass("font-mono")
    expect(screen.getByRole("link", { name: "See their page" })).toHaveAttribute("href", "/vendors/lola-s-ukay")
    expect(screen.getByRole("link", { name: "Matina Night Flea" })).toHaveAttribute("href", "/events/matina-night-flea/shop")
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /Denim jacket|Corduroy pants|Vintage tote/ })).toHaveLength(3)
  })

  it("shows the booth photo as the header's cover, loaded first", () => {
    render(<BoothView event={event} vendor={{ ...lola, avatarUrl: "https://files.test/lola-booth.webp" }} />)

    const cover = screen.getByRole("heading", { level: 1 }).closest("header")!.querySelector("img")!
    expect(cover).toHaveAttribute("src", "https://files.test/lola-booth.webp")
    expect(cover).toHaveAttribute("alt", "")
    expect(cover).not.toHaveAttribute("loading")
  })

  it("has no cover without a booth photo", () => {
    render(<BoothView event={event} vendor={lola} />)

    expect(screen.getByRole("heading", { level: 1 }).closest("header")!.querySelector("img")).toBeNull()
  })

  it("opens a product's details: photos, name, price, category and description", async () => {
    const shop = marketVendor("Lola's Ukay", "A-03", [
      marketProduct("Denim jacket", "Preloved clothing", {
        price: 1250,
        description: "Light wash, size M.",
        photoUrls: ["https://files.test/1.webp", "https://files.test/2.webp", "https://files.test/3.webp"],
      }),
    ])
    render(<BoothView event={event} vendor={shop} />)

    await userEvent.click(screen.getByRole("button", { name: /Denim jacket/ }))

    const sheet = screen.getByRole("dialog", { name: "Denim jacket" })
    expect(within(sheet).getByText("₱1,250")).toBeInTheDocument()
    expect(within(sheet).getByText("Preloved clothing")).toBeInTheDocument()
    expect(within(sheet).getByText("Light wash, size M.")).toBeInTheDocument()
    expect(within(sheet).getByText("Photo 1 of 3")).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "Previous photo" })).toHaveAttribute("aria-disabled", "true")
    expect(within(sheet).getByRole("button", { name: "Next photo" })).toHaveAttribute("aria-disabled", "false")
    expect(within(sheet).getAllByRole("img")).toHaveLength(3)
  })

  // Focus never drops to the page at the ends (02 §3.6): the buttons stay
  // focusable and say they're unavailable instead of being disabled.
  it("keeps focus on Next at the last photo", async () => {
    const shop = marketVendor("Lola's Ukay", "A-03", [marketProduct("Denim jacket", "Preloved clothing", { photoUrls: ["https://files.test/1.webp", "https://files.test/2.webp"] })])
    render(<BoothView event={event} vendor={shop} />)
    await userEvent.click(screen.getByRole("button", { name: /Denim jacket/ }))
    const next = screen.getByRole("button", { name: "Next photo" })

    next.focus()
    await userEvent.keyboard("{Enter}{Enter}")

    expect(screen.getByText("Photo 2 of 2")).toBeInTheDocument()
    expect(next).toHaveAttribute("aria-disabled", "true")
    expect(next).not.toBeDisabled()
    expect(next).toHaveFocus()
  })

  it("gives focus back to the product's tile when the sheet closes", async () => {
    render(<BoothView event={event} vendor={lola} />)
    const tile = screen.getByRole("button", { name: /Denim jacket/ })

    await userEvent.click(tile)
    await userEvent.keyboard("{Escape}")

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(tile).toHaveFocus()
  })

  it("gives focus to the product's tile when a sheet opened from the market page closes", async () => {
    search = new URLSearchParams({ product: lola.products[2]!.id })
    render(<BoothView event={event} vendor={lola} />)

    await userEvent.keyboard("{Escape}")

    expect(screen.getByRole("button", { name: /Vintage tote/ })).toHaveFocus()
  })

  it("marks a sold out or food product in its details, and closes", async () => {
    render(<BoothView event={event} vendor={marketVendor("Mixed", "A-05", [lola.products[1]!, kape.products[0]!])} />)

    await userEvent.click(screen.getByRole("button", { name: /Corduroy pants/ }))
    expect(within(screen.getByRole("dialog")).getByText("Sold out today")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: /Cold brew/ }))
    expect(within(screen.getByRole("dialog")).getByText("Buy at the booth")).toBeInTheDocument()
  })

  it("opens the product in the link", () => {
    search = new URLSearchParams({ product: lola.products[2]!.id })
    render(<BoothView event={event} vendor={lola} />)

    expect(screen.getByRole("dialog", { name: "Vintage tote" })).toBeInTheDocument()
  })

  it("counts a product view each time its sheet opens, and none for the booth itself", async () => {
    vi.mocked(api.POST).mockClear()
    render(
      <StrictMode>
        <BoothView event={event} vendor={lola} />
      </StrictMode>
    )
    expect(api.POST).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole("button", { name: /Denim jacket/ }))
    await userEvent.click(screen.getByRole("button", { name: "Close" }))
    await userEvent.click(screen.getByRole("button", { name: /Denim jacket/ }))

    const jacket = viewed({ productId: lola.products[0]!.id })
    expect(vi.mocked(api.POST).mock.calls).toEqual([jacket, jacket])
  })

  it("counts the product a link opens", () => {
    vi.mocked(api.POST).mockClear()
    search = new URLSearchParams({ product: lola.products[2]!.id })
    render(<BoothView event={event} vendor={lola} />)

    expect(vi.mocked(api.POST).mock.calls).toEqual([viewed({ productId: lola.products[2]!.id })])
  })

  it("says when the shop hasn't listed products yet", () => {
    render(<BoothView event={event} vendor={paper} />)

    expect(screen.getByText("Paper Bayani hasn't listed products yet. Find them at A-01.")).toBeInTheDocument()
  })

  it("says when the booth isn't at this market", () => {
    render(<BoothView event={event} vendor={null} />)

    expect(screen.getByRole("heading", { name: "This booth isn't at this market." })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Shop Matina Night Flea" })).toHaveAttribute("href", "/events/matina-night-flea/shop")
  })
})

// While a market or booth page streams in on a slow phone (02 P3).
describe("MarketSkeleton", () => {
  it("says it is loading, with the placeholder shapes hidden from screen readers", () => {
    const { container } = render(<MarketSkeleton />)

    expect(screen.getByRole("status")).toHaveTextContent("Loading the market…")
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0)
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })

  it("has a booth version: the shop's header and a two-column product grid", () => {
    const { container } = render(<MarketSkeleton booth />)

    expect(screen.getByRole("status")).toHaveTextContent("Loading the shop…")
    expect(container.querySelector(".grid-cols-2 .aspect-square")).not.toBeNull()
  })
})
