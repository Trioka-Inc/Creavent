import { manilaInstant, manilaParts, type OrderingStatus } from "@creavent/shared"
import { screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { marketProduct, marketVendor } from "@/components/market/fixtures"
import { api } from "@/lib/api"
import { renderWithQuery as render } from "@/test-utils"

import { card } from "./fixtures"
import { ShopToday, ShopTodaySkeleton } from "./shop-today"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))

const day = (offset: number) => manilaParts(new Date(Date.now() + offset * 86_400_000)).date
const kalachuchi = card("Kalachuchi Weekday Market", day(0), day(6), { shopOnline: true, venueName: "Kalachuchi Covered Court", coverUrl: "https://files.test/cover.webp" })
const lola = marketVendor("Lola's Ukay", "K-01", [marketProduct("Denim jacket")], { avatarUrl: "https://files.test/lola.webp" })
const kape = marketVendor("Kape Dabaw", "K-05", [marketProduct("Cold brew", "Food and drinks")])
const paper = marketVendor("Paper Bayani", "K-04", [])

// Open all day from yesterday to tomorrow, so these tests don't depend on the hour.
const open: OrderingStatus = {
  serverTime: new Date().toISOString(),
  enabled: true,
  startsAt: manilaInstant(day(-1), "00:00").toISOString(),
  endsAt: manilaInstant(day(1), "23:59").toISOString(),
  cutoffMinutes: 0,
  acceptMinutes: 5,
  deliveryFeeFrom: 50,
  deliveryCities: ["Davao City"],
  eventName: kalachuchi.name,
  venueName: kalachuchi.venueName,
  booths: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.GET).mockResolvedValue({ data: open, response: { status: 200 } } as never)
})

// Shop today on the home page (B3c): the markets running today, their live
// ordering status, and a rail of their shops.
describe("ShopToday", () => {
  it("shows today's market with its live status and a rail of its shops, each opening its booth", async () => {
    render(<ShopToday markets={[{ event: kalachuchi, vendors: [lola, kape, paper] }]} />)

    const section = screen.getByRole("region", { name: "Shop today" })
    const market = within(section).getByRole("link", { name: /Kalachuchi Weekday Market/ })
    expect(market).toHaveAttribute("href", "/events/kalachuchi-weekday-market/shop")
    // Every shop at the market, as its page counts them.
    expect(within(market).getByText("3 shops · Kalachuchi Covered Court")).toBeInTheDocument()
    expect(await within(section).findByText("Open now")).toBeInTheDocument()
    expect(within(section).getByText("Delivery from ₱50")).toBeInTheDocument()

    // Shops with products only: the rail is for buying.
    expect(within(section).getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["Lola's Ukay", "Kape Dabaw"])
    expect(within(screen.getByRole("article", { name: "Lola's Ukay" })).getByRole("link")).toHaveAttribute("href", "/events/kalachuchi-weekday-market/shop/lola-s-ukay")
    expect(within(screen.getByRole("article", { name: "Lola's Ukay" })).getByText("K-01")).toBeInTheDocument()
    expect(within(screen.getByRole("article", { name: "Kape Dabaw" })).getByText("Buy at the booth")).toBeInTheDocument()
  })

  it("shows 12 shops, then See all, counting every shop as the market page does", () => {
    const shops = Array.from({ length: 13 }, (_, i) => marketVendor(`Shop ${i + 1}`, `A-${i + 1}`, [marketProduct("Tote")], { slug: `shop-${i + 1}` }))
    render(<ShopToday markets={[{ event: kalachuchi, vendors: [...shops, paper] }]} />)

    expect(screen.getAllByRole("article")).toHaveLength(12)
    expect(screen.getByText("14 shops · Kalachuchi Covered Court")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See all 14 shops" })).toHaveAttribute("href", "/events/kalachuchi-weekday-market/shop")
  })

  it("marks a booth that isn't taking orders now Buy at the booth, from the status it already reads", async () => {
    vi.mocked(api.GET).mockResolvedValue({
      data: { ...open, booths: [{ vendorProfileId: lola.vendorProfileId, slug: lola.slug, shopName: lola.shopName, slotLabel: "K-01", takingOrders: false }] },
      response: { status: 200 },
    } as never)
    render(<ShopToday markets={[{ event: kalachuchi, vendors: [lola] }]} />)

    expect(await within(screen.getByRole("article", { name: "Lola's Ukay" })).findByText("Buy at the booth")).toBeInTheDocument()
    expect(api.GET).toHaveBeenCalledTimes(1)
  })

  it("names a market with one shop in the singular, and has no See all", () => {
    render(<ShopToday markets={[{ event: kalachuchi, vendors: [lola] }]} />)

    expect(screen.getByText("1 shop · Kalachuchi Covered Court")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /See all/ })).not.toBeInTheDocument()
  })

  it("shows nothing when no market running today has a shop with products", () => {
    const { container } = render(<ShopToday markets={[{ event: kalachuchi, vendors: [paper] }]} />)

    expect(container).toBeEmptyDOMElement()
  })
})

// While Shop today streams in after the listing (a cold API can take up to a minute).
describe("ShopTodaySkeleton", () => {
  it("keeps Shop today's place and says it is loading", () => {
    render(<ShopTodaySkeleton />)

    const section = screen.getByRole("region", { name: "Shop today" })
    expect(within(section).getByRole("status")).toHaveTextContent("Loading today's markets…")
    expect(within(section).queryByRole("link")).not.toBeInTheDocument()
  })
})
