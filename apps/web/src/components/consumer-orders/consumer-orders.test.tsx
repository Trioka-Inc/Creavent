import type { ConsumerBoothOrder, ConsumerOrder } from "@creavent/shared"
import { act, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { playChime } from "@/components/vendor-orders/sound"
import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { OrderPage } from "./order-page"
import { OrdersList } from "./orders-list"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))
vi.mock("@/components/vendor-orders/sound", () => ({ playChime: vi.fn(), turnOnSound: vi.fn(), soundOn: () => true, useSoundOn: () => true }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const ID = "o1000000-0000-4000-8000-000000000042"
const items = [
  { productId: "e1000000-0000-4000-8000-000000000001", name: "Denim jacket", photoUrl: null, unitPrice: 450, quantity: 1, lineTotal: 450 },
  { productId: "e1000000-0000-4000-8000-000000000002", name: "Vintage tote", photoUrl: null, unitPrice: 800, quantity: 1, lineTotal: 800 },
]
// A booth order in the market order (05 §6.1).
function booth(overrides: Partial<ConsumerBoothOrder> = {}): ConsumerBoothOrder {
  return {
    id: "b1000000-0000-4000-8000-000000000001",
    orderNumber: "ORD-0042",
    status: "placed",
    shopName: "Lola's Ukay",
    slug: "lolas-ukay",
    slotLabel: "B-04",
    avatarUrl: null,
    items,
    subtotal: 1250,
    declineReason: null,
    declineNote: null,
    cancelReason: null,
    canceledBy: null,
    failReason: null,
    refund: null,
    ...overrides,
  }
}
const BOOTH_STATUS = { waiting: "placed", awaiting_payment: "accepted", paid: "paid", completed: "completed", failed: "failed", unfulfilled: "declined", canceled: "canceled", payment_expired: "payment_expired" } as const
// One booth's market order unless `booths` says otherwise; the booth's status follows the market order's.
function order(overrides: Partial<ConsumerOrder> = {}, one: Partial<ConsumerBoothOrder> = {}): ConsumerOrder {
  const now = new Date().toISOString()
  const status = overrides.status ?? "waiting"
  return {
    id: ID,
    number: "MKT-0042",
    status,
    event: { slug: "lanang-holiday-flea", name: "Lanang Holiday Flea" },
    booths: [booth({ status: BOOTH_STATUS[status], ...one })],
    subtotal: 1250,
    deliveryFee: 80,
    deliveryDistanceKm: 6.2,
    total: 1330,
    currency: "PHP",
    dropoff: { label: "Home", recipientName: "Rina Villanueva", phone: "+639000000003", addressLine: "12 Example St", landmark: "Beside the green gate", barangay: "Matina Crossing", city: "Davao City", notes: null },
    cancelReason: null,
    canceledBy: null,
    failReason: null,
    placedAt: now,
    acceptBy: new Date(Date.now() + 4 * 60_000).toISOString(),
    paymentOpenedAt: null,
    payBy: null,
    payExtendedAt: null,
    paidAt: null,
    payExtensionMinutes: 5,
    serverTime: now,
    canCancel: true,
    canPay: false,
    payment: null,
    refunds: { due: 0, refunded: 0 },
    delivery: null,
    ...overrides,
  }
}
const tita = (overrides: Partial<ConsumerBoothOrder> = {}) =>
  booth({ id: "b1000000-0000-4000-8000-000000000002", orderNumber: "ORD-0043", shopName: "Thrift Tita", slug: "thrift-tita", slotLabel: "B-05", items: [{ productId: "e1000000-0000-4000-8000-000000000003", name: "Rattan bag", photoUrl: null, unitPrice: 300, quantity: 2, lineTotal: 600 }], subtotal: 600, ...overrides })
const kape = (overrides: Partial<ConsumerBoothOrder> = {}) =>
  booth({ id: "b1000000-0000-4000-8000-000000000003", orderNumber: "ORD-0044", shopName: "Kape't Kahoy", slug: "kape-t-kahoy", slotLabel: "C-01", items: [{ productId: "e1000000-0000-4000-8000-000000000004", name: "Wooden tray", photoUrl: null, unitPrice: 200, quantity: 1, lineTotal: 200 }], subtotal: 200, ...overrides })

// Accepted, with time to pay: as GET /api/orders/:id answers after the vendor accepts (01 §5.4).
const at = (ms: number) => new Date(Date.now() + ms).toISOString()
const pending = { status: "pending" as const, inProgress: false, amount: 1330, method: null, paidAt: null }
function accepted(overrides: Partial<ConsumerOrder> = {}) {
  return order({ status: "awaiting_payment", paymentOpenedAt: at(-12_000), payBy: at(9 * 60_000 + 48_000), canPay: true, payment: pending, ...overrides })
}

let answers: ConsumerOrder[] = []
function serve(...pages: ConsumerOrder[]) {
  answers = pages
  vi.mocked(api.GET).mockImplementation((async (path: string) => {
    if (path === "/api/public-config") return { data: { supportEmail: "support@creavent.example", googleSignIn: false }, response: { status: 200 } }
    if (path === "/api/orders") return { data: { serverTime: new Date().toISOString(), orders: answers }, response: { status: 200 } }
    const next = answers.length > 1 ? answers.shift()! : answers[0]
    return { data: next, response: { status: 200 } }
  }) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  document.title = "Order · Creavent"
})
afterEach(() => vi.useRealTimers())

// /orders/[id] (docs/event-shop/02-flows-and-pages.md §3.5 for the states B4 reaches).
describe("OrderPage", () => {
  it("waits for the vendor with a countdown, the steps, the vendor line and Cancel order", async () => {
    serve(order())
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Waiting for Lola's Ukay" })).toBeInTheDocument()
    expect(screen.getByText("Keep this page open. When Lola's Ukay accepts, we play a sound.")).toBeInTheDocument()
    expect(screen.getByRole("timer")).toHaveTextContent(/^Answer by .* · [34]:\d\d left$/)
    expect(screen.getByRole("list", { name: "Progress" })).toBeInTheDocument()
    expect(screen.getByText("Lola's Ukay sees your first name, barangay, city and mobile number so they can prepare your order and contact you about it.")).toBeInTheDocument()
    expect(screen.getByText("Not paid yet")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeInTheDocument()
  })

  it("plays the accepted chime and announces it when a refresh first shows the order accepted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    serve(order(), accepted())
    renderWithQuery(<OrderPage id={ID} />)
    await screen.findByRole("heading", { name: "Waiting for Lola's Ukay" })
    await act(() => vi.advanceTimersByTimeAsync(10_000))

    expect(await screen.findByRole("heading", { name: "Lola's Ukay accepted your order" })).toBeInTheDocument()
    expect(playChime).toHaveBeenCalledWith("accepted")
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(/^Lola's Ukay accepted your order\. Pay by \d{1,2}(:\d{2})? [AP]M\.$/)
    expect(document.title).toBe("(1) Pay for MKT-0042 · Creavent")
  })

  it("cancels after a confirm", async () => {
    serve(order())
    vi.mocked(api.POST).mockResolvedValue({ data: order({ status: "canceled", canceledBy: "consumer", canCancel: false }), response: { status: 200 } } as never)
    renderWithQuery(<OrderPage id={ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Cancel order" }))
    const confirm = await screen.findByRole("dialog", { name: "Cancel MKT-0042?" })
    expect(within(confirm).getByText("Lola's Ukay will be told.")).toBeInTheDocument()
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel order" }))

    expect(api.POST).toHaveBeenCalledWith("/api/orders/{id}/cancel", { params: { path: { id: ID } } })
    expect(await screen.findByRole("heading", { name: "You canceled this order" })).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Progress" })).not.toBeInTheDocument()
  })

  it("gives the decline reason and the vendor's note, without the steps", async () => {
    serve(order({ status: "unfulfilled", canCancel: false }, { status: "declined", declineReason: "out_of_stock", declineNote: "Only the blue one is left." }))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Lola's Ukay can't take this order" })).toBeInTheDocument()
    expect(screen.getByText("An item in your order is out of stock.")).toBeInTheDocument()
    expect(screen.getByText("Note from Lola's Ukay: Only the blue one is left.")).toBeInTheDocument()
    expect(screen.getByText("Nothing was charged.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to Lola's Ukay" })).toHaveAttribute("href", "/events/lanang-holiday-flea/shop/lolas-ukay")
    expect(screen.queryByRole("list", { name: "Progress" })).not.toBeInTheDocument()
  })

  it.each([
    [{ status: "unfulfilled" as const }, { status: "expired" as const }, "Lola's Ukay didn't answer in time"],
    [{ status: "canceled" as const, canceledBy: "vendor" as const, cancelReason: "Accepted by mistake" }, { canceledBy: "vendor" as const, cancelReason: "Accepted by mistake" }, "Lola's Ukay canceled this order"],
    [{ status: "canceled" as const, canceledBy: "system" as const, cancelReason: "The vendor is unavailable" }, {}, "This order was canceled"],
  ])("says what happened: %o", async (overrides, one, headline) => {
    serve(order({ ...overrides, canCancel: false }, one))
    renderWithQuery(<OrderPage id={ID} />)
    expect(await screen.findByRole("heading", { name: headline })).toBeInTheDocument()
    const reason = (overrides as { cancelReason?: string }).cancelReason
    if (reason) expect(screen.getByText(reason)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument()
  })
})

// Paying after acceptance (02 P7, §3.5; 03 §2.3) with Maya Checkout.
describe("OrderPage, paying", () => {
  const assign = vi.fn()
  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, assign, search: "", pathname: `/orders/${ID}` })
  })
  afterEach(() => vi.unstubAllGlobals())

  it("shows the plain countdown, the clock time, the test mode note and Pay, and sends the consumer to Maya", async () => {
    serve(accepted())
    vi.mocked(api.POST).mockResolvedValue({ data: { checkoutUrl: "https://payments-web-sandbox.maya.ph/v2/checkout?id=c1" }, response: { status: 200 } } as never)
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Lola's Ukay accepted your order" })).toBeInTheDocument()
    expect(screen.getByText(/^Pay ₱1,330 by \d{1,2}(:\d{2})? [AP]M to confirm it\.$/)).toBeInTheDocument()
    expect(screen.getByRole("timer")).toHaveTextContent(/^9:4\d left$/)
    expect(screen.getByText(/^Items go back to the booth at \d{1,2}(:\d{2})? [AP]M\.$/)).toBeInTheDocument()
    expect(screen.getByRole("note")).toHaveTextContent("don't use Google Pay with a real card")
    expect(screen.queryByRole("button", { name: /Add 5 minutes/ })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: "Pay ₱1,330" }))

    expect(api.POST).toHaveBeenCalledWith("/api/orders/{id}/pay", { params: { path: { id: ID } } })
    expect(assign).toHaveBeenCalledWith("https://payments-web-sandbox.maya.ph/v2/checkout?id=c1")
    expect(screen.getByRole("button", { name: "Opening Maya…" })).toBeDisabled()
  })

  it("says why Pay was refused, and lets the consumer tap again", async () => {
    serve(accepted())
    vi.mocked(api.POST).mockResolvedValue({ data: undefined, error: { message: "We couldn't reach Maya, our test payment provider. Try again in a moment." }, response: { status: 503 } } as never)
    renderWithQuery(<OrderPage id={ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Pay ₱1,330" }))

    const { toast } = await import("sonner")
    expect(toast.error).toHaveBeenCalledWith("We couldn't reach Maya, our test payment provider. Try again in a moment.")
    expect(screen.getByRole("button", { name: "Pay ₱1,330" })).toBeEnabled()
    expect(assign).not.toHaveBeenCalled()
  })

  it("offers the one extension in the last minute, and then says it can't be added again", async () => {
    serve(accepted({ payBy: at(48_000) }))
    vi.mocked(api.POST).mockResolvedValue({ data: accepted({ payBy: at(5 * 60_000 + 48_000), payExtendedAt: at(0) }), response: { status: 200 } } as never)
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByText("Need 5 more minutes?")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Add 5 minutes" }))

    expect(api.POST).toHaveBeenCalledWith("/api/orders/{id}/extend-payment", { params: { path: { id: ID } } })
    expect(await screen.findByText("You added 5 minutes. You can't add more.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Add 5 minutes" })).not.toBeInTheDocument()
    expect(screen.getByRole("timer")).toHaveTextContent(/^[56]:\d\d left$/)
  })

  it("checks the payment on the way back from Maya, then shows it paid with the receipt", async () => {
    vi.stubGlobal("location", { ...window.location, assign, search: "?payment=success", pathname: `/orders/${ID}` })
    const replace = vi.spyOn(window.history, "replaceState")
    serve(accepted())
    vi.mocked(api.POST).mockResolvedValue({
      data: order({ status: "paid", canCancel: false, paidAt: at(0), payment: { ...pending, status: "paid", method: "paymaya", paidAt: "2026-12-19T11:09:00.000Z" } }),
      response: { status: 200 },
    } as never)
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Paid. We're booking a rider." })).toBeInTheDocument()
    expect(api.POST).toHaveBeenCalledWith("/api/orders/{id}/payment/check", { params: { path: { id: ID } } })
    expect(replace).toHaveBeenCalledWith(null, "", `/orders/${ID}`)
    expect(screen.getByText("Paid ₱1,330 · Maya Wallet (test) · Sat, Dec 19 · 7:09 PM")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Your order" })).getByText("Paid")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument()
  })

  it("still checks on the way back when React runs the page's effects twice (development)", async () => {
    vi.stubGlobal("location", { ...window.location, assign, search: "?payment=failure", pathname: `/orders/${ID}` })
    serve(accepted())
    vi.mocked(api.POST).mockResolvedValue({ data: accepted({ payment: { ...pending, status: "failed" } }), response: { status: 200 } } as never)
    renderWithQuery(
      <React.StrictMode>
        <OrderPage id={ID} />
      </React.StrictMode>
    )

    expect(await screen.findByRole("heading", { name: "Your payment didn't go through" })).toBeInTheDocument()
    expect(api.POST).toHaveBeenCalledWith("/api/orders/{id}/payment/check", { params: { path: { id: ID } } })
  })

  it("says Checking your payment while Maya hasn't answered, with no Pay and no Cancel", async () => {
    vi.stubGlobal("location", { ...window.location, assign, search: "?payment=success", pathname: `/orders/${ID}` })
    serve(accepted())
    vi.mocked(api.POST).mockResolvedValue({ data: accepted(), response: { status: 200 } } as never)
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Checking your payment…" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Pay/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument()
  })

  it("offers Try again until pay_by when the payment didn't go through", async () => {
    serve(accepted({ payment: { ...pending, status: "failed" } }))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Your payment didn't go through" })).toBeInTheDocument()
    expect(screen.getByText(/^Nothing was charged\. You can try again until \d{1,2}(:\d{2})? [AP]M\.$/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Your order" })).getByText("Didn't go through")).toBeInTheDocument()
  })

  it.each([
    ["after pay_by", { payBy: at(-30_000), canPay: false }],
    ["while Maya authenticates the payment", { canPay: false, payment: { ...pending, inProgress: true } }],
  ])("keeps the items held and says Confirming payment %s", async (_, overrides) => {
    serve(accepted(overrides))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Confirming payment…" })).toBeInTheDocument()
    expect(screen.getByText("Your items are still held. We'll update this page when Maya confirms.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Pay|Try again|Add/ })).not.toBeInTheDocument()
  })

  it("says time to pay ran out, with the way back to the booth", async () => {
    serve(order({ status: "payment_expired", canCancel: false, payBy: at(-120_000), payment: { ...pending, status: "expired" } }))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Time to pay ran out" })).toBeInTheDocument()
    expect(screen.getByText("Nothing was charged. Lola's Ukay has been told.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to Lola's Ukay" })).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Progress" })).not.toBeInTheDocument()
  })
})

// Delivery (02 P8, §3.5): the rider card, each delivery status, and how an order ends.
describe("OrderPage, delivery", () => {
  const paidPayment = { status: "paid" as const, inProgress: false, amount: 1330, method: "paymaya", paidAt: "2026-12-19T11:09:00.000Z" }
  const delivery = (overrides: Partial<NonNullable<ConsumerOrder["delivery"]>> = {}): ConsumerOrder["delivery"] => ({
    status: "needs_staff",
    riderName: null,
    riderPhone: null,
    vehiclePlate: null,
    riderAssignedAt: null,
    pickedUpAt: null,
    deliveredAt: null,
    ...overrides,
  })
  const rider = { riderName: "Juan D.", riderPhone: "+639000000009", vehiclePlate: "ABC 1234", riderAssignedAt: "2026-12-19T11:20:00.000Z" }
  const paid = (d: ConsumerOrder["delivery"]) => order({ status: "paid", canCancel: false, paidAt: "2026-12-19T11:09:00.000Z", payment: paidPayment, delivery: d })

  it("says the rider is being booked while staff book it, never how", async () => {
    serve(paid(delivery()))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Paid. We're booking a rider." })).toBeInTheDocument()
    expect(screen.getByText("Paid, booking a rider")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Call rider" })).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/needs.staff|Maxim|staff_maxim/i)
  })

  it("shows the rider card once a rider is assigned: name, plate and Call rider", async () => {
    serve(paid(delivery({ status: "rider_assigned", ...rider })))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Your rider: Juan D. · ABC 1234" })).toBeInTheDocument()
    expect(screen.getByText("Going to Lola's Ukay to pick up your order.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Call rider" })).toHaveAttribute("href", "tel:+639000000009")
    expect(screen.getAllByText("Rider assigned").length).toBeGreaterThan(0)
  })

  it("names a rider with no plate on its own", async () => {
    serve(paid(delivery({ status: "rider_assigned", ...rider, vehiclePlate: null })))
    renderWithQuery(<OrderPage id={ID} />)
    expect(await screen.findByRole("heading", { name: "Your rider: Juan D." })).toBeInTheDocument()
  })

  it("says it is on the way once picked up, with the rider card", async () => {
    serve(paid(delivery({ status: "picked_up", ...rider, pickedUpAt: "2026-12-19T11:30:00.000Z" })))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "On the way to you" })).toBeInTheDocument()
    expect(screen.getByText("Juan D. · ABC 1234")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Call rider" })).toBeInTheDocument()
  })

  it("announces the rider when a refresh brings one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    serve(paid(delivery()), paid(delivery({ status: "rider_assigned", ...rider })))
    renderWithQuery(<OrderPage id={ID} />)
    await screen.findByRole("heading", { name: "Paid. We're booking a rider." })
    await act(() => vi.advanceTimersByTimeAsync(10_000))

    expect(await screen.findByRole("heading", { name: "Your rider: Juan D. · ABC 1234" })).toBeInTheDocument()
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Your rider is Juan D., going to Lola's Ukay to pick up your order.")
  })

  it("says there is a delivery problem when the rider was sent back, until staff book another", async () => {
    // As the API sends it: the rider's details are gone, the time a rider was assigned stays.
    serve(paid(delivery({ status: "needs_staff", riderAssignedAt: rider.riderAssignedAt })))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Delivery problem. We're on it." })).toBeInTheDocument()
    expect(screen.getByText("We'll update this page and email you.")).toBeInTheDocument()
    expect(screen.getByText("Delivery problem")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Call rider" })).not.toBeInTheDocument()
  })

  it("says when it was delivered, with every step done", async () => {
    serve(order({ status: "completed", canCancel: false, paidAt: "2026-12-19T11:09:00.000Z", payment: paidPayment, delivery: delivery({ status: "delivered", ...rider, deliveredAt: "2026-12-19T11:48:00.000Z" }) }))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Delivered at 7:48 PM" })).toBeInTheDocument()
    // The badge, and the last of the progress steps, all done.
    expect(screen.getAllByText("Delivered")).toHaveLength(2)
    expect(screen.getByRole("list", { name: "Progress" })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Call rider" })).not.toBeInTheDocument()
  })

  it("gives staff's reason when it couldn't be delivered, says no money moved, and hides the steps", async () => {
    serve(order({ status: "failed", canCancel: false, failReason: "No rider found", payment: paidPayment, refunds: { due: 1330, refunded: 0 }, delivery: delivery({ status: "failed" }) }))
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "We couldn't deliver this order" })).toBeInTheDocument()
    expect(screen.getByText("No rider found")).toBeInTheDocument()
    expect(screen.getByText("Everything you paid will be refunded. This was a test payment, so no money moved.")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Your order" })).getByText("₱1,330 due")).toBeInTheDocument()
    expect(screen.getByText("Not delivered")).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Progress" })).not.toBeInTheDocument()
  })
})

// An order from several booths (05 §7.2): one row per booth, one countdown, one payment.
describe("OrderPage, several booths", () => {
  it("waits for every booth with one countdown and each booth's answer", async () => {
    serve({ ...order(), subtotal: 2050, total: 2130, booths: [booth({ status: "accepted" }), tita(), kape({ status: "declined", declineReason: "out_of_stock" })] })
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "Waiting for 3 booths" })).toBeInTheDocument()
    expect(screen.getByText(/^Booths have until \d{1,2}(:\d{2})? [AP]M to answer\. You can pay as soon as they all have\.$/)).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Lola's Ukay" })).getByText("Accepted")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Thrift Tita" })).getByText("Waiting")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Kape't Kahoy" })).getByText("Declined: An item in your order is out of stock.")).toBeInTheDocument()
    const confirm = (await userEvent.click(screen.getByRole("button", { name: "Cancel order" })), await screen.findByRole("dialog", { name: "Cancel MKT-0042?" }))
    expect(within(confirm).getByText("The booths will be told.")).toBeInTheDocument()
  })

  it("is ready to pay for the booths that accepted, striking through the one that didn't answer", async () => {
    serve({ ...accepted({ subtotal: 1850, total: 1930, payment: { ...pending, amount: 1930 } }), booths: [booth({ status: "accepted" }), tita({ status: "accepted" }), kape({ status: "expired" })] })
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "2 of 3 booths accepted" })).toBeInTheDocument()
    const missing = screen.getByRole("region", { name: "Kape't Kahoy" })
    expect(within(missing).getByText("Didn't answer in time")).toBeInTheDocument()
    expect(within(missing).getByText("Wooden tray")).toHaveClass("line-through")
    expect(screen.getByRole("button", { name: "Pay ₱1,930" })).toBeInTheDocument()
    expect(screen.getByText(/^Items go back to the booths at /)).toBeInTheDocument()
  })

  it("says none of the booths could take it, with the way back to the market", async () => {
    serve({ ...order({ status: "unfulfilled", canCancel: false }), booths: [booth({ status: "declined", declineReason: "out_of_stock" }), tita({ status: "expired" })] })
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByRole("heading", { name: "None of the booths could take this order" })).toBeInTheDocument()
    expect(screen.getByText("Nothing was charged.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to the market" })).toHaveAttribute("href", "/events/lanang-holiday-flea/shop")
  })

  it("says which booth couldn't hand over and what will be refunded", async () => {
    const paidPayment = { status: "paid" as const, inProgress: false, amount: 1930, method: "paymaya", paidAt: "2026-12-19T11:09:00.000Z" }
    serve({
      ...order({ status: "paid", canCancel: false, subtotal: 1250, total: 1930, paidAt: paidPayment.paidAt, payment: paidPayment, refunds: { due: 600, refunded: 0 } }),
      booths: [booth({ status: "paid" }), tita({ status: "failed", failReason: "Sold out", refund: { amount: 600, status: "due" } })],
    })
    renderWithQuery(<OrderPage id={ID} />)

    expect(await screen.findByText("Thrift Tita couldn't hand over your items. ₱600 will be refunded.")).toBeInTheDocument()
    const summary = screen.getByRole("region", { name: "Your order" })
    expect(within(summary).getByText("₱1,930")).toBeInTheDocument()
    expect(within(summary).getByText("₱600 due")).toBeInTheDocument()
  })
})

describe("OrdersList (/orders)", () => {
  it("lists the orders with the shop, the market, the number, the total, the badge and the next step", async () => {
    serve(order(), order({ id: "o1000000-0000-4000-8000-000000000041", number: "MKT-0041", status: "unfulfilled", canCancel: false }, { declineReason: "closing_soon" }))
    renderWithQuery(<OrdersList />)

    const first = await screen.findByRole("article", { name: /MKT-0042/ })
    expect(within(first).getByText("Lola's Ukay")).toBeInTheDocument()
    expect(within(first).getByText("Lanang Holiday Flea")).toBeInTheDocument()
    expect(within(first).getByText("₱1,330")).toBeInTheDocument()
    expect(within(first).getByText("Waiting for the vendor")).toBeInTheDocument()
    expect(within(first).getByText(/^Answer by /)).toBeInTheDocument()
    expect(within(first).getByRole("link", { name: /MKT-0042/ })).toHaveAttribute("href", `/orders/${ID}`)
    expect(within(screen.getByRole("article", { name: /MKT-0041/ })).getByText("Declined")).toBeInTheDocument()
  })

  it("lists an order from several booths as one row with how many booths", async () => {
    serve({ ...order({ total: 2130 }), booths: [booth(), tita(), kape()] })
    renderWithQuery(<OrdersList />)

    const row = await screen.findByRole("article", { name: /MKT-0042/ })
    expect(within(row).getByText("Lola's Ukay, Thrift Tita and 1 more")).toBeInTheDocument()
    expect(within(row).getByText("3 booths")).toBeInTheDocument()
    expect(within(row).getByText("Waiting for the booths")).toBeInTheDocument()
  })

  it("is empty with a way to find a market", async () => {
    serve()
    renderWithQuery(<OrdersList />)
    expect(await screen.findByText("No orders yet. Find a market to shop.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See upcoming events" })).toHaveAttribute("href", "/")
  })
})
