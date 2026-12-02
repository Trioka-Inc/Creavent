import { manilaInstant, manilaParts, type OrderingStatus } from "@creavent/shared"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { turnOnSound } from "@/components/vendor-orders/sound"
import { api } from "@/lib/api"
import { addToBasket, readBasket } from "@/lib/basket"
import { renderWithQuery, signedInMe } from "@/test-utils"
import { Checkout } from "./checkout"

const push = vi.fn()
const replace = vi.fn()
let search = new URLSearchParams()
vi.mock("next/navigation", () => ({ useSearchParams: () => search, useRouter: () => ({ push, replace }) }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn() } }))
vi.mock("@/components/vendor-orders/sound", () => ({ turnOnSound: vi.fn(async () => true) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const DAY = 86_400_000
const VENDOR = "f1000000-0000-4000-8000-000000000001"
const JACKET = "e1000000-0000-4000-8000-000000000001"
const TOTE = "e1000000-0000-4000-8000-000000000002"
const HOME = "a1000000-0000-4000-8000-000000000001"
const TITA = "f1000000-0000-4000-8000-000000000002"
const BAG = "e1000000-0000-4000-8000-000000000003"
const market = { eventSlug: "lanang-holiday-flea", eventName: "Lanang Holiday Flea" }
const lola = { vendorSlug: "lolas-ukay", vendorProfileId: VENDOR, shopName: "Lola's Ukay" }
const tita = { vendorSlug: "thrift-tita", vendorProfileId: TITA, shopName: "Thrift Tita" }

const status: OrderingStatus = {
  serverTime: new Date().toISOString(),
  enabled: true,
  startsAt: manilaInstant(manilaParts(new Date(Date.now() - DAY)).date, "00:00").toISOString(),
  endsAt: manilaInstant(manilaParts(new Date(Date.now() + DAY)).date, "23:59").toISOString(),
  cutoffMinutes: 0,
  acceptMinutes: 5,
  deliveryFeeFrom: 50,
  deliveryCities: ["Davao City"],
  eventName: "Lanang Holiday Flea",
  venueName: "Sampaguita Event Grounds",
  booths: [
    { vendorProfileId: VENDOR, slug: "lolas-ukay", shopName: "Lola's Ukay", slotLabel: "B-04", takingOrders: true },
    { vendorProfileId: TITA, slug: "thrift-tita", shopName: "Thrift Tita", slotLabel: "B-05", takingOrders: true },
  ],
}
const home = { id: HOME, label: "Home", recipientName: "Rina Villanueva", phone: "+639000000003", addressLine: "12 Example St", landmark: "Beside the green gate", barangay: "Matina Crossing", city: "Davao City", isDefault: true }
const lines = [
  { productId: JACKET, name: "Denim jacket", photoUrl: null, unitPrice: 450, quantity: 1, lineTotal: 450 },
  { productId: TOTE, name: "Vintage tote", photoUrl: null, unitPrice: 800, quantity: 1, lineTotal: 800 },
]
const quoted = {
  delivery: { inRange: true, fee: 65, distanceKm: 3.46, basis: "formula" },
  items: lines,
  booths: [{ vendorProfileId: VENDOR, shopName: "Lola's Ukay", slotLabel: "B-04", items: lines, subtotal: 1250 }],
  subtotal: 1250,
  total: 1315,
}
const bag = { productId: BAG, name: "Rattan bag", photoUrl: null, unitPrice: 300, quantity: 2, lineTotal: 600 }
// Two booths: one delivery fee for both (05 §7.2).
const twoBooths = {
  ...quoted,
  items: [...lines, bag],
  booths: [...quoted.booths, { vendorProfileId: TITA, shopName: "Thrift Tita", slotLabel: "B-05", items: [bag], subtotal: 600 }],
  subtotal: 1850,
  total: 1915,
}
const me = { ...signedInMe, fullName: "Rina Villanueva", phone: "+639000000003" }

function serve(options: { me?: unknown; addresses?: unknown[]; quote?: unknown } = {}) {
  vi.mocked(api.GET).mockImplementation((async (path: string) => {
    if (path === "/api/events/{slug}/ordering") return { data: status, response: { status: 200 } }
    if (path === "/api/me") return options.me === null ? { data: undefined, response: { status: 401 } } : { data: options.me ?? me, response: { status: 200 } }
    if (path === "/api/me/addresses") return { data: { addresses: options.addresses ?? [home] }, response: { status: 200 } }
    if (path === "/api/public-config") return { data: { googleSignIn: true, supportEmail: "support@creavent.example" }, response: { status: 200 } }
    return { data: undefined, response: { status: 404 } }
  }) as never)
  vi.mocked(api.POST).mockImplementation((async (path: string) => {
    if (path === "/api/events/{slug}/orders/quote") return options.quote ?? { data: quoted, response: { status: 200 } }
    return { data: { id: "o1000000-0000-4000-8000-000000000001" }, response: { status: 201 } }
  }) as never)
}

const renderCheckout = () => renderWithQuery(<Checkout slug="lanang-holiday-flea" />)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  search = new URLSearchParams(`items=${JACKET}.1,${TOTE}.1`)
})

// /events/[slug]/shop/checkout (docs/event-shop/02-flows-and-pages.md P5, §3.2; 05 §7.2).
describe("Checkout", () => {
  it("asks a signed-out visitor to log in or sign up, keeping the basket in next", async () => {
    serve({ me: null })
    renderCheckout()

    expect(await screen.findByRole("heading", { name: "Log in or create an account to order" })).toBeInTheDocument()
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeInTheDocument()
    const next = encodeURIComponent(`/events/lanang-holiday-flea/shop/checkout?items=${JACKET}.1,${TOTE}.1`)
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", `/login?next=${next}`)
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute("href", `/signup?for=shop&next=${next}`)
  })

  it("shows the booth, the items, the fee with its distance, the totals and the privacy notice", async () => {
    serve()
    renderCheckout()

    expect(await screen.findByText("Lanang Holiday Flea, Sampaguita Event Grounds")).toBeInTheDocument()
    const booth = await screen.findByRole("region", { name: "Lola's Ukay" })
    expect(within(booth).getByText("B-04")).toBeInTheDocument()
    expect(within(booth).getByText("Vintage tote")).toBeInTheDocument()
    expect(screen.getByText("Delivery ₱65 · 3.46 km")).toBeInTheDocument()
    expect(screen.getByText("Based on the distance from the market to your address. You pay us, and we book and pay the rider.")).toBeInTheDocument()
    const totals = screen.getByRole("region", { name: "Totals" })
    expect(within(totals).getByText("₱1,250")).toBeInTheDocument()
    expect(within(totals).getByText("₱1,315")).toBeInTheDocument()
    expect(screen.getByText(/To deliver this order, we share your name, mobile number, delivery address and map pin with the courier/)).toBeInTheDocument()
    expect(screen.getByText("The vendor will see your first name, barangay, city and mobile number so they can prepare your order and contact you about it.")).toBeInTheDocument()
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
  })

  it("places the order with the prices and fee it showed, turns on sound, clears the basket and opens the order", async () => {
    serve()
    addToBasket(market, lola, { productId: JACKET, name: "Denim jacket", price: 450 }, 1)
    renderCheckout()

    await userEvent.click(await screen.findByRole("button", { name: "Place order · ₱1,315" }))

    expect(turnOnSound).toHaveBeenCalled()
    expect(api.POST).toHaveBeenCalledWith("/api/events/{slug}/orders", {
      params: { path: { slug: "lanang-holiday-flea" } },
      body: { addressId: HOME, items: [{ productId: JACKET, quantity: 1, unitPrice: 450 }, { productId: TOTE, quantity: 1, unitPrice: 800 }], deliveryFee: 65 },
    })
    expect(push).toHaveBeenCalledWith("/orders/o1000000-0000-4000-8000-000000000001")
    expect(readBasket()).toBeNull()
  })

  it("stops Place order for an address too far from the market", async () => {
    serve({ quote: { data: { ...quoted, delivery: { inRange: false, fee: null, distanceKm: 21.2, basis: "formula" }, total: null }, response: { status: 200 } } })
    renderCheckout()

    expect(await screen.findByText("Too far for delivery from this market.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Place order/ })).toBeDisabled()
  })

  it("shows a refusal from the API beside Place order", async () => {
    serve()
    renderCheckout()
    vi.mocked(api.POST).mockImplementation((async (path: string) =>
      path === "/api/events/{slug}/orders"
        ? { error: { message: "The price of Denim jacket changed from ₱450 to ₱500. Check your basket and place the order again." }, response: { status: 409 } }
        : { data: quoted, response: { status: 200 } }) as never)

    await userEvent.click(await screen.findByRole("button", { name: "Place order · ₱1,315" }))

    expect(await screen.findByText("The price of Denim jacket changed from ₱450 to ₱500. Check your basket and place the order again.")).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })

  it("lets the consumer try again when Place order can't reach Creavent", async () => {
    serve()
    renderCheckout()
    vi.mocked(api.POST).mockImplementation((async (path: string) => {
      if (path === "/api/events/{slug}/orders") throw new TypeError("Failed to fetch")
      return { data: quoted, response: { status: 200 } }
    }) as never)

    await userEvent.click(await screen.findByRole("button", { name: "Place order · ₱1,315" }))

    expect(await screen.findByText("We couldn't reach Creavent. Check your connection and try again.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Place order · ₱1,315" })).toBeEnabled()
  })

  it("says the market isn't taking orders when its ordering status can't be read", async () => {
    serve()
    const get = vi.mocked(api.GET).getMockImplementation()!
    vi.mocked(api.GET).mockImplementation((async (path: string, init: unknown) =>
      path === "/api/events/{slug}/ordering" ? { data: undefined, response: { status: 404 } } : (get as unknown as (p: string, i: unknown) => unknown)(path, init)) as never)
    renderCheckout()

    expect(await screen.findByText("This market isn't taking orders online right now.")).toBeInTheDocument()
  })

  it("says when a price changed since the item went in the basket, and shows the new one", async () => {
    const repriced = [{ ...lines[0]!, unitPrice: 500, lineTotal: 500 }, lines[1]!]
    serve({ quote: { data: { ...quoted, items: repriced, booths: [{ ...quoted.booths[0]!, items: repriced, subtotal: 1300 }], subtotal: 1300, total: 1365 }, response: { status: 200 } } })
    addToBasket(market, lola, { productId: JACKET, name: "Denim jacket", price: 450 }, 1)
    addToBasket(market, lola, { productId: TOTE, name: "Vintage tote", price: 800 }, 1)
    renderCheckout()

    expect(await screen.findByText("The price of Denim jacket changed from ₱450 to ₱500. Check your basket and place the order again.")).toBeInTheDocument()
    expect(screen.queryByText(/The price of Vintage tote/)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Place order · ₱1,365" })).toBeInTheDocument()
  })

  it("marks an item that can't be ordered anymore, with Remove", async () => {
    serve({ quote: { error: { message: "Denim jacket isn't available anymore.", details: [{ path: JACKET, message: "Not available anymore" }] }, response: { status: 409 } } })
    addToBasket(market, lola, { productId: JACKET, name: "Denim jacket", price: 450 }, 1)
    renderCheckout()

    const item = (await screen.findByText("Denim jacket")).closest("li")!
    expect(within(item).getByText("Not available anymore")).toBeInTheDocument()
    expect(within(item).getByRole("button", { name: "Remove Denim jacket" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Place order/ })).toBeDisabled()
  })

  it("asks for a mobile number when the account has none", async () => {
    serve({ me: { ...me, phone: null } })
    renderCheckout()

    expect(await screen.findByLabelText("Your mobile number")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Place order/ })).toBeDisabled()
  })

  it("asks for an address when there is none, showing the items and their subtotal meanwhile", async () => {
    serve({ addresses: [], quote: { data: { items: quoted.items, booths: quoted.booths, subtotal: 1250, total: null }, response: { status: 200 } } })
    renderCheckout()

    const link = await screen.findByRole("link", { name: "Add an address" })
    expect(link.getAttribute("href")).toMatch(/^\/account\/addresses\/new\?next=/)
    expect(await screen.findByText("Vintage tote")).toBeInTheDocument()
    expect(screen.queryByText("Checking your basket…")).not.toBeInTheDocument()
    expect(api.POST).toHaveBeenCalledWith("/api/events/{slug}/orders/quote", {
      params: { path: { slug: "lanang-holiday-flea" } },
      body: { items: [{ productId: JACKET, quantity: 1 }, { productId: TOTE, quantity: 1 }] },
    })
    const totals = screen.getByRole("region", { name: "Totals" })
    expect(within(totals).getByText("₱1,250")).toBeInTheDocument()
    expect(within(totals).queryByText("Delivery")).not.toBeInTheDocument()
    expect(within(totals).queryByText("Total")).not.toBeInTheDocument()
    expect(screen.getByText("Add an address to see the delivery fee.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Place order" })).toBeDisabled()
  })

  it("says the basket is empty without items", async () => {
    search = new URLSearchParams()
    serve()
    renderCheckout()

    expect(await screen.findByText("Your basket is empty.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to Lanang Holiday Flea" })).toHaveAttribute("href", "/events/lanang-holiday-flea/shop")
  })

  it("groups the items by booth with each booth's subtotal, then one delivery fee and the total", async () => {
    search = new URLSearchParams(`items=${JACKET}.1,${TOTE}.1,${BAG}.2`)
    serve({ quote: { data: twoBooths, response: { status: 200 } } })
    renderCheckout()

    const lolaGroup = await screen.findByRole("region", { name: "Lola's Ukay" })
    const titaGroup = screen.getByRole("region", { name: "Thrift Tita" })
    expect(within(lolaGroup).getByText("Subtotal ₱1,250")).toBeInTheDocument()
    expect(within(titaGroup).getByText("Rattan bag")).toBeInTheDocument()
    expect(within(titaGroup).getByText("Subtotal ₱600")).toBeInTheDocument()
    const totals = screen.getByRole("region", { name: "Totals" })
    expect(within(totals).getByText("₱1,850")).toBeInTheDocument()
    expect(within(totals).getByText("₱65")).toBeInTheDocument()
    expect(within(totals).getByText("₱1,915")).toBeInTheDocument()
    expect(screen.getByText("Each booth accepts its part. You pay only for what they accept, and one rider brings everything.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Place order · ₱1,915" }))
    expect(api.POST).toHaveBeenCalledWith("/api/events/{slug}/orders", {
      params: { path: { slug: "lanang-holiday-flea" } },
      body: { addressId: HOME, items: [{ productId: JACKET, quantity: 1, unitPrice: 450 }, { productId: TOTE, quantity: 1, unitPrice: 800 }, { productId: BAG, quantity: 2, unitPrice: 300 }], deliveryFee: 65 },
    })
  })

  it("names the booth that refused at Place order and offers Remove from basket for it", async () => {
    search = new URLSearchParams(`items=${JACKET}.1,${TOTE}.1,${BAG}.2`)
    serve({ quote: { data: twoBooths, response: { status: 200 } } })
    addToBasket(market, lola, { productId: JACKET, name: "Denim jacket", price: 450 }, 1)
    addToBasket(market, lola, { productId: TOTE, name: "Vintage tote", price: 800 }, 1)
    addToBasket(market, tita, { productId: BAG, name: "Rattan bag", price: 300 }, 2)
    renderCheckout()
    vi.mocked(api.POST).mockImplementation((async (path: string) =>
      path === "/api/events/{slug}/orders" ? { error: { message: "Thrift Tita isn't taking orders right now." }, response: { status: 409 } } : { data: twoBooths, response: { status: 200 } }) as never)

    await userEvent.click(await screen.findByRole("button", { name: "Place order · ₱1,915" }))

    const titaGroup = screen.getByRole("region", { name: "Thrift Tita" })
    expect(await within(titaGroup).findByText("Thrift Tita isn't taking orders right now.")).toBeInTheDocument()
    await userEvent.click(within(titaGroup).getByRole("button", { name: "Remove from basket" }))
    expect(replace).toHaveBeenCalledWith(`/events/lanang-holiday-flea/shop/checkout?items=${JACKET}.1,${TOTE}.1`)
    expect(readBasket()!.booths.map((b) => b.shopName)).toEqual(["Lola's Ukay"])
  })
})
