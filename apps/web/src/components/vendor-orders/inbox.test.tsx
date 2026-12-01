import { act, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { catalog, product } from "@/components/products/fixtures"
import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { inbox, SERVER_NOW, vendorOrder } from "./fixtures"
import { OrdersInbox, vendorNextStep } from "./inbox"
import { VendorOrdersProvider } from "./live"
import { playChime, turnOnSound } from "./sound"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() } }))
vi.mock("next/navigation", () => ({ usePathname: () => "/vendor/orders", useRouter: () => ({ push: vi.fn() }) }))
let soundIsOn = false
vi.mock("./sound", () => ({ playChime: vi.fn(), soundOn: () => soundIsOn, turnOnSound: vi.fn(async () => (soundIsOn = true)), resumeSound: vi.fn(), useSoundOn: () => soundIsOn }))

type Routes = { open: unknown[]; done?: unknown; one?: unknown; products?: unknown }
function serve(routes: Routes) {
  vi.mocked(api.GET).mockImplementation(async (path: string, init?: { params?: { query?: { view?: string } } }) => {
    if (path === "/api/vendor/products") return { data: routes.products ?? catalog([]), response: { status: 200 } } as never
    if (path === "/api/vendor/orders/{id}") return { data: routes.one, response: { status: 200 } } as never
    if (init?.params?.query?.view === "done") return { data: routes.done ?? inbox([]), response: { status: 200 } } as never
    const next = routes.open.length > 1 ? routes.open.shift() : routes.open[0]
    return { data: next, response: { status: 200 } } as never
  })
}

const poll = () => act(() => vi.advanceTimersByTimeAsync(5000))
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

function renderInbox() {
  return renderWithQuery(
    <VendorOrdersProvider enabled>
      <OrdersInbox />
    </VendorOrdersProvider>
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date("2026-12-19T11:02:00.000Z"))
  vi.clearAllMocks()
  soundIsOn = false
})

afterEach(() => {
  vi.useRealTimers()
})

// /vendor/orders (docs/event-shop/02-flows-and-pages.md P6, §3.2, §3.6; 03 §10.7).
describe("OrdersInbox (/vendor/orders)", () => {
  it("lists New and In progress as headed sections, with the answer buttons on new orders", async () => {
    const fresh = vendorOrder({ number: "ORD-0042" })
    const accepted = vendorOrder({ number: "ORD-0041", status: "accepted", payBy: "2026-12-19T11:12:00.000Z" })
    serve({ open: [inbox([fresh, accepted])] })
    renderInbox()

    const newSection = await screen.findByRole("region", { name: "New 1" })
    const card = within(newSection).getByRole("article")
    expect(within(card).getByRole("timer")).toHaveTextContent("5:00")
    expect(within(card).getByText("Goods ₱1,250")).toBeInTheDocument()
    expect(within(card).getByText("For Ana · Buhangin, Davao City")).toBeInTheDocument()
    expect(within(card).getByRole("button", { name: "Accept" })).toBeInTheDocument()
    expect(within(card).getByRole("button", { name: "Decline" })).toBeInTheDocument()
    const progress = screen.getByRole("region", { name: "In progress 1" })
    expect(within(progress).getByText("Waiting for payment. Set the items aside until 7:12 PM.")).toBeInTheDocument()
    expect(screen.getByText(/^Updated /)).toBeInTheDocument()
  })

  it("says when the customer paid, when Maya is still confirming after pay_by, and when time ran out (02 P6)", async () => {
    const paid = vendorOrder({ status: "paid", payBy: "2026-12-19T11:12:00.000Z", paidAt: SERVER_NOW })
    const confirming = vendorOrder({ status: "accepted", payBy: "2026-12-19T11:01:00.000Z" })
    const extended = vendorOrder({ status: "accepted", payBy: "2026-12-19T11:17:00.000Z", payExtendedAt: SERVER_NOW })
    serve({ open: [inbox([paid, confirming, extended])] })
    renderInbox()

    const progress = await screen.findByRole("region", { name: "In progress 3" })
    expect(within(progress).getByText("Paid, get it ready")).toBeInTheDocument()
    expect(within(progress).getByText("Paid. Get it ready. We're booking a rider.")).toBeInTheDocument()
    expect(within(progress).getByText("Confirming payment. Keep the items aside.")).toBeInTheDocument()
    expect(within(progress).getByText("Waiting for payment. Set the items aside until 7:17 PM. The customer added time.")).toBeInTheDocument()
    expect(vendorNextStep(vendorOrder({ status: "payment_expired" }), Date.parse(SERVER_NOW))).toBe("Not paid in time. Put the items back.")
  })

  it("shows the first three items on a card and how many more, so five big orders still fit one screen", async () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ productId: `0d000000-0000-4000-8000-0000000003${String(i).padStart(2, "0")}`, name: `Item ${i + 1}`, photoUrl: null, unitPrice: 100, quantity: 1, lineTotal: 100 }))
    serve({ open: [inbox([vendorOrder({ items, subtotal: 2000 })])] })
    renderInbox()

    const card = within(await screen.findByRole("region", { name: "New 1" })).getByRole("article")
    expect(within(card).getAllByRole("listitem")).toHaveLength(3)
    expect(within(card).queryByText("Item 4")).not.toBeInTheDocument()
    expect(within(card).getByText("and 17 more items")).toBeInTheDocument()
  })

  it("turns on sound with a test chime, asks if it was heard, and gives the volume hint on No", async () => {
    serve({ open: [inbox([])] })
    renderInbox()

    expect(await screen.findByText("Sound off")).toBeInTheDocument()
    await user().click(screen.getByRole("button", { name: "Turn on sound" }))
    expect(turnOnSound).toHaveBeenCalled()
    expect(playChime).toHaveBeenCalledWith("new")
    expect(screen.getByText("Did you hear it?")).toBeInTheDocument()
    await user().click(screen.getByRole("button", { name: "No" }))
    expect(screen.getByText("Turn up the volume. On iPhone, also turn off silent mode.")).toBeInTheDocument()
  })

  it("keeps the screen on with the wake lock, asking again when the page is visible again", async () => {
    const release = vi.fn(async () => undefined)
    const request = vi.fn(async () => ({ release, addEventListener: vi.fn() }))
    Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true })
    serve({ open: [inbox([])] })
    renderInbox()

    await user().click(await screen.findByRole("switch", { name: "Keep screen on" }))
    expect(request).toHaveBeenCalledWith("screen")
    expect(await screen.findByText("Screen stays on")).toBeInTheDocument()
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(request).toHaveBeenCalledTimes(2)
    delete (navigator as { wakeLock?: unknown }).wakeLock
  })

  it("says the screen may sleep when the phone has no wake lock", async () => {
    serve({ open: [inbox([])] })
    renderInbox()
    await user().click(await screen.findByRole("switch", { name: "Keep screen on" }))
    expect(screen.getByText("Screen may sleep. If your phone sleeps, you'll only get an email.")).toBeInTheDocument()
  })

  it("says where ordering is open when there are no orders", async () => {
    serve({ open: [inbox([])], products: catalog([product()]) })
    renderInbox()
    expect(await screen.findByText("Ordering is open at Lanang Holiday Flea until 10 PM. New orders show here.")).toBeInTheDocument()
  })

  it("asks for products first when the vendor has none", async () => {
    serve({ open: [inbox([], { orderingNow: [] })], products: catalog([]) })
    renderInbox()
    expect(await screen.findByText("Add products so customers can order from your booth.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Add a product" })).toHaveAttribute("href", "/vendor/products/new")
  })

  it("changes a card in place when the customer cancels, and moves it only after 10 seconds without a touch", async () => {
    const order = vendorOrder({ number: "ORD-0042" })
    serve({ open: [inbox([]), inbox([order]), inbox([])], one: { ...order, status: "canceled", canceledBy: "consumer" } })
    renderInbox()
    await screen.findByText(/Ordering is open at/)
    await poll()
    await user().click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Not now" }))
    await poll()

    const card = await screen.findByRole("article", { name: /ORD-0042/ })
    expect(await within(card).findByText("Canceled by the customer")).toBeInTheDocument()
    expect(within(card).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("ORD-0042: Canceled by the customer")

    await act(() => vi.advanceTimersByTimeAsync(6000))
    await user().pointer({ keys: "[MouseLeft]", target: card })
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(screen.getByRole("article", { name: /ORD-0042/ })).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(screen.queryByRole("article", { name: /ORD-0042/ })).not.toBeInTheDocument()
  })

  it("shows answered orders under Done", async () => {
    serve({ open: [inbox([])], done: inbox([vendorOrder({ number: "ORD-0040", status: "expired" })]) })
    renderInbox()
    await user().click(await screen.findByRole("button", { name: /^Done/ }))
    const card = await screen.findByRole("article", { name: /ORD-0040/ })
    expect(within(card).getByText("Missed")).toBeInTheDocument()
    expect(within(card).getByText("Missed. You didn't answer in time.")).toBeInTheDocument()
  })
})
