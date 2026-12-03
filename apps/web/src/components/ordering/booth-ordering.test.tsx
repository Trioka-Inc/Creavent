import { manilaInstant, manilaParts, type OrderingStatus } from "@creavent/shared"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { BoothView } from "@/components/market/booth-view"
import { marketFixture, marketProduct, marketVendor } from "@/components/market/fixtures"
import { MarketView } from "@/components/market/market-view"
import { publicEventFixture } from "@/components/public/fixtures"
import { api } from "@/lib/api"
import { addToBasket } from "@/lib/basket"
import { renderWithQuery, signedInMe } from "@/test-utils"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const event = publicEventFixture({ shopOnline: true })
const jacket = marketProduct("Denim jacket", "Preloved clothing", { price: 450 })
const brew = marketProduct("Cold brew", "Food and drinks", { price: 120 })
const lola = marketVendor("Lola's Ukay", "B-04", [jacket, brew])
const DAY = 86_400_000
const market = { eventSlug: event.slug, eventName: event.name }
const kalye = { vendorSlug: "kalye-kicks", vendorProfileId: "f1000000-0000-4000-8000-000000000999", shopName: "Kalye Kicks" }
const sneakers = { productId: "e1000000-0000-4000-8000-000000000999", name: "Sneakers", price: 1800 }

// Open all day from yesterday to tomorrow, so these tests don't depend on the hour.
function status(overrides: Partial<OrderingStatus> = {}): OrderingStatus {
  return {
    serverTime: new Date().toISOString(),
    enabled: true,
    startsAt: manilaInstant(manilaParts(new Date(Date.now() - DAY)).date, "00:00").toISOString(),
    endsAt: manilaInstant(manilaParts(new Date(Date.now() + DAY)).date, "23:59").toISOString(),
    cutoffMinutes: 0,
    acceptMinutes: 5,
    deliveryFeeFrom: 50,
    deliveryCities: ["Davao City"],
    eventName: event.name,
    venueName: event.venueName,
    booths: [{ vendorProfileId: lola.vendorProfileId, slug: lola.slug, shopName: lola.shopName, slotLabel: "B-04", takingOrders: true }],
    ...overrides,
  }
}

function serve(s: OrderingStatus, me: unknown = null, addresses: unknown[] = []) {
  vi.mocked(api.GET).mockImplementation((async (path: string) => {
    if (path === "/api/events/{slug}/ordering") return { data: s, response: { status: 200 } }
    if (path === "/api/me") return me ? { data: me, response: { status: 200 } } : { data: undefined, response: { status: 401 } }
    if (path === "/api/me/addresses") return { data: { addresses }, response: { status: 200 } }
    return { data: undefined, response: { status: 404 } }
  }) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

async function openSheet(name: string) {
  await userEvent.click(screen.getByRole("button", { name: new RegExp(name) }))
  return screen.findByRole("dialog", { name })
}

// Ordering on a booth (docs/event-shop/02-flows-and-pages.md P3, P5).
describe("ordering at a booth", () => {
  it("shows the live banner and adds a product with its quantity to the basket", async () => {
    serve(status())
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    expect(await screen.findByText(/^Ordering is open until .*\. Delivery from ₱50 within Davao City\.$/)).toBeInTheDocument()
    const sheet = await openSheet("Denim jacket")
    await userEvent.click(await within(sheet).findByRole("button", { name: "More" }))
    expect(within(sheet).getByRole("status")).toHaveTextContent("2")
    await userEvent.click(within(sheet).getByRole("button", { name: "Add to basket" }))

    // At the top, so it never covers the basket bar and its Review order at the bottom.
    expect(toast.success).toHaveBeenCalledWith("Added to your basket.", { position: "top-center" })
    const bar = await screen.findByRole("complementary", { name: "Your basket" })
    expect(within(bar).getByText("2 items · ₱900 + delivery from ₱50")).toBeInTheDocument()
    expect(within(bar).getByRole("link", { name: "Review order" })).toHaveAttribute("href", `/events/${event.slug}/shop/checkout?items=${jacket.id}.2`)
  })

  it("shows no ordering banner at a market that has ended", async () => {
    serve(status({ enabled: false }))
    renderWithQuery(<BoothView event={{ ...event, status: "completed" }} vendor={lola} />)
    await screen.findByRole("heading", { level: 1, name: "Lola's Ukay" })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(/Online ordering is off/)).not.toBeInTheDocument()
  })

  it("shows the exact fee and distance for a signed-in consumer's default address", async () => {
    serve(status(), signedInMe, [{ id: "a1000000-0000-4000-8000-000000000001", isDefault: true }])
    vi.mocked(api.POST).mockResolvedValue({ data: { delivery: { inRange: true, fee: 65, distanceKm: 3.46, basis: "formula" } }, response: { status: 200 } } as never)
    addToBasket(market, { vendorSlug: lola.slug, vendorProfileId: lola.vendorProfileId, shopName: lola.shopName }, { productId: jacket.id, name: jacket.name, price: 450 }, 1)
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    expect(await screen.findByText("1 item · ₱450 + ₱65 delivery · 3.46 km")).toBeInTheDocument()
  })

  it("says when the default address is too far", async () => {
    serve(status(), signedInMe, [{ id: "a1000000-0000-4000-8000-000000000001", isDefault: true }])
    vi.mocked(api.POST).mockResolvedValue({ data: { delivery: { inRange: false, fee: null, distanceKm: 21.2, basis: "formula" } }, response: { status: 200 } } as never)
    addToBasket(market, { vendorSlug: lola.slug, vendorProfileId: lola.vendorProfileId, shopName: lola.shopName }, { productId: jacket.id, name: jacket.name, price: 450 }, 1)
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    expect(await screen.findByText("Too far for delivery from this market.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Review order" })).toBeInTheDocument()
  })

  it("disables Add to basket with the reason before ordering opens", async () => {
    const later = new Date(Date.now() + 2 * DAY)
    serve(status({ startsAt: manilaInstant(manilaParts(later).date, "15:00").toISOString(), endsAt: manilaInstant(manilaParts(later).date, "23:00").toISOString() }))
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    const sheet = await openSheet("Denim jacket")
    const button = await within(sheet).findByRole("button", { name: /^Ordering opens / })
    expect(button).toBeDisabled()
    expect(within(sheet).queryByRole("button", { name: "Add to basket" })).not.toBeInTheDocument()
  })

  it("marks food, and every product of a booth not taking orders, Buy at the booth with no Add", async () => {
    serve(status({ booths: [{ ...status().booths[0]!, takingOrders: false }] }))
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    await waitFor(() => expect(screen.getAllByText("Buy at the booth")).toHaveLength(2))
    const sheet = await openSheet("Denim jacket")
    expect(within(sheet).getByText("Buy at the booth")).toBeInTheDocument()
    expect(within(sheet).queryByRole("button", { name: "Add to basket" })).not.toBeInTheDocument()
  })

  it("adds another booth's item to the same basket, and lists each booth's items in the basket", async () => {
    serve(status())
    addToBasket(market, kalye, sneakers, 1)
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    const sheet = await openSheet("Denim jacket")
    await userEvent.click(await within(sheet).findByRole("button", { name: "Add to basket" }))
    expect(screen.queryByRole("dialog", { name: "Start a new basket?" })).not.toBeInTheDocument()
    const bar = await screen.findByRole("complementary", { name: "Your basket" })
    expect(within(bar).getByText("2 items from 2 booths · ₱2,250 + delivery from ₱50")).toBeInTheDocument()
    expect(within(bar).getByRole("list", { name: "Kalye Kicks" })).toHaveTextContent("Sneakers")
    expect(within(bar).getByRole("list", { name: "Lola's Ukay" })).toHaveTextContent("Denim jacket")
    expect(within(bar).getByRole("link", { name: "Review order" })).toHaveAttribute("href", `/events/${event.slug}/shop/checkout?items=${sneakers.productId}.1,${jacket.id}.1`)
  })

  it("asks before starting a new basket when the basket is from another market", async () => {
    serve(status())
    addToBasket({ eventSlug: "riverside-night-market", eventName: "Riverside Night Market" }, kalye, sneakers, 1)
    renderWithQuery(<BoothView event={event} vendor={lola} />)

    const sheet = await openSheet("Denim jacket")
    await userEvent.click(await within(sheet).findByRole("button", { name: "Add to basket" }))
    const ask = await screen.findByRole("dialog", { name: "Start a new basket?" })
    expect(within(ask).getByText("Your basket from Riverside Night Market will be cleared.")).toBeInTheDocument()
    await userEvent.click(within(ask).getByRole("button", { name: "Start a new basket" }))
    expect(await screen.findByText("1 item · ₱450 + delivery from ₱50")).toBeInTheDocument()
  })

  it("shows the market's basket on the market page too, with Review order", async () => {
    serve(status())
    addToBasket(market, kalye, sneakers, 2)
    renderWithQuery(<MarketView event={event} market={marketFixture([lola])} query={{}} />)

    const bar = await screen.findByRole("complementary", { name: "Your basket" })
    // The starting fee comes with the ordering status, which may answer after the bar shows.
    expect(await within(bar).findByText("2 items · ₱3,600 + delivery from ₱50")).toBeInTheDocument()
    expect(within(bar).getByRole("link", { name: "Review order" })).toHaveAttribute("href", `/events/${event.slug}/shop/checkout?items=${sneakers.productId}.2`)
  })
})
