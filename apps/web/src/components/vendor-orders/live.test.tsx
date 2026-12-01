import { onlineManager } from "@tanstack/react-query"
import { act, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { inbox, vendorOrder } from "./fixtures"
import { VendorOrdersProvider } from "./live"
import { playChime, soundOn } from "./sound"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))
vi.mock("next/navigation", () => ({ usePathname: () => "/vendor/products", useRouter: () => ({ push: vi.fn() }) }))
vi.mock("./sound", () => ({ playChime: vi.fn(), soundOn: vi.fn(() => false), turnOnSound: vi.fn(), resumeSound: vi.fn(), useSoundOn: () => false }))

const answers: unknown[] = []
function serve(...pages: unknown[]) {
  answers.push(...pages)
  vi.mocked(api.GET).mockImplementation(async () => {
    const next = answers.length > 1 ? answers.shift() : answers[0]
    if (next instanceof Error) throw next
    return { data: next, response: { status: 200 } } as never
  })
}

async function poll() {
  await act(() => vi.advanceTimersByTimeAsync(5000))
}

function renderPage() {
  return renderWithQuery(
    <VendorOrdersProvider enabled>
      <p>Products page</p>
    </VendorOrdersProvider>
  )
}

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date("2026-12-19T11:02:12.000Z"))
  answers.length = 0
  vi.clearAllMocks()
  document.title = "Products · Creavent"
})

afterEach(() => {
  vi.useRealTimers()
})

// The full-screen new-order alert on every vendor page (docs/event-shop/02-flows-and-pages.md
// P6, 03 §8.1 and §10.7).
describe("VendorOrdersProvider", () => {
  it("opens the full-screen alert for a new order a refresh brings, and Not now closes it for good", async () => {
    const order = vendorOrder({ number: "ORD-0042" })
    serve(inbox([]), inbox([order]))
    renderPage()
    await screen.findByText("Products page")
    await poll()

    const alert = await screen.findByRole("alertdialog", { name: "New order" })
    expect(within(alert).getByText("ORD-0042")).toBeInTheDocument()
    expect(within(alert).getByText("Denim jacket")).toBeInTheDocument()
    expect(within(alert).getByText("Goods ₱1,250")).toBeInTheDocument()
    expect(within(alert).getByText("For Ana · Buhangin, Davao City")).toBeInTheDocument()
    expect(within(alert).getByRole("timer")).toHaveTextContent("Answer in 5:00")
    expect(within(alert).getByRole("button", { name: "Accept" })).toBeInTheDocument()
    expect(within(alert).getByRole("button", { name: "Decline" })).toBeInTheDocument()
    expect(document.title).toBe("(1) New order · Creavent")

    await user().click(within(alert).getByRole("button", { name: "Not now" }))
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    await poll()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalled()
    expect(document.title).toBe("(1) New order · Creavent")
  })

  it("sets the first load as the baseline: no alert and no chime for orders already waiting", async () => {
    vi.mocked(soundOn).mockReturnValue(true)
    serve(inbox([vendorOrder()]))
    renderPage()
    await screen.findByText("Products page")
    await poll()

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(playChime).not.toHaveBeenCalledWith("new")
  })

  it("chimes and vibrates for a new order, and again every 30 seconds while one waits", async () => {
    vi.mocked(soundOn).mockReturnValue(true)
    const vibrate = vi.fn()
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true })
    serve(inbox([]), inbox([vendorOrder()]))
    renderPage()
    await screen.findByText("Products page")
    await poll()
    await screen.findByRole("alertdialog")

    expect(playChime).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledWith([300, 150, 300, 150, 300])
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(vi.mocked(playChime).mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it("plays the paid tone once when an order waiting for payment is paid, and never for one first seen paid", async () => {
    vi.mocked(soundOn).mockReturnValue(true)
    const waiting = vendorOrder({ status: "accepted", payBy: "2026-12-19T11:12:00.000Z" })
    serve(inbox([waiting, vendorOrder({ status: "paid" })]), inbox([{ ...waiting, status: "paid" }, vendorOrder({ status: "paid" })]))
    renderPage()
    await screen.findByText("Products page")
    expect(playChime).not.toHaveBeenCalled()
    await poll()
    await poll()

    expect(vi.mocked(playChime).mock.calls).toEqual([["paid"]])
  })

  it("doesn't poll a page other than Orders with no market ordering and no open order", async () => {
    serve(inbox([], { orderingNow: [] }))
    renderPage()
    await screen.findByText("Products page")
    await poll()
    await poll()

    expect(api.GET).toHaveBeenCalledTimes(1)
  })

  it("holds Accept for 10 seconds on the full-screen confirmation, and Undo sends nothing", async () => {
    const order = vendorOrder({ number: "ORD-0042" })
    serve(inbox([]), inbox([order]))
    vi.mocked(api.POST).mockResolvedValue({ data: { ...order, status: "accepted" }, response: { status: 200 } } as never)
    renderPage()
    await screen.findByText("Products page")
    await poll()

    await user().click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept" }))
    const confirmation = await screen.findByRole("alertdialog", { name: "Order accepted" })
    expect(within(confirmation).getByText("Vintage tote")).toBeInTheDocument()
    expect(within(confirmation).getByText("Set the items aside until 7:12 PM. The customer pays next.")).toBeInTheDocument()
    expect(within(confirmation).getByRole("button", { name: /Undo/ })).toHaveTextContent("Undo · 10")

    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(within(confirmation).getByRole("button", { name: /Undo/ })).toHaveTextContent("Undo · 8")
    await user().click(within(confirmation).getByRole("button", { name: /Undo/ }))
    await act(() => vi.advanceTimersByTimeAsync(12_000))
    expect(api.POST).not.toHaveBeenCalled()
    // Undo goes back to the new-order alert.
    expect(screen.getByRole("alertdialog", { name: "New order" })).toBeInTheDocument()

    await user().click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Accept" }))
    await act(() => vi.advanceTimersByTimeAsync(9_000))
    expect(api.POST).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1_500))
    expect(api.POST).toHaveBeenCalledWith("/api/vendor/orders/{id}/accept", expect.objectContaining({ params: { path: { id: order.id } } }))
  })

  it("sends a held accept at once when the page is about to be hidden", async () => {
    const order = vendorOrder()
    serve(inbox([]), inbox([order]))
    vi.mocked(api.POST).mockResolvedValue({ data: { ...order, status: "accepted" }, response: { status: 200 } } as never)
    renderPage()
    await screen.findByText("Products page")
    await poll()
    await user().click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept" }))

    await act(async () => {
      window.dispatchEvent(new Event("pagehide"))
    })
    expect(api.POST).toHaveBeenCalledTimes(1)
  })

  it("is a modal alert, and gives focus back to where it was when it closes", async () => {
    serve(inbox([]), inbox([vendorOrder()]))
    renderWithQuery(
      <VendorOrdersProvider enabled>
        <button type="button">Edit product</button>
      </VendorOrdersProvider>
    )
    const edit = await screen.findByRole("button", { name: "Edit product" })
    edit.focus()
    await poll()

    const alert = await screen.findByRole("alertdialog")
    expect(alert).toHaveAttribute("aria-modal", "true")
    await user().click(within(alert).getByRole("button", { name: "Not now" }))
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(edit).toHaveFocus()
  })

  it("sends a held accept at once, with keepalive, when the vendor leaves the vendor area (Back)", async () => {
    const order = vendorOrder()
    serve(inbox([]), inbox([order]))
    vi.mocked(api.POST).mockResolvedValue({ data: { ...order, status: "accepted" }, response: { status: 200 } } as never)
    const { unmount } = renderPage()
    await screen.findByText("Products page")
    await poll()
    await user().click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept" }))
    expect(api.POST).not.toHaveBeenCalled()

    unmount()
    expect(api.POST).toHaveBeenCalledTimes(1)
    expect(api.POST).toHaveBeenCalledWith("/api/vendor/orders/{id}/accept", expect.objectContaining({ params: { path: { id: order.id } }, keepalive: true }))
  })

  it("shows a refused accept in the confirmation, with Close", async () => {
    const order = vendorOrder()
    serve(inbox([]), inbox([order]))
    vi.mocked(api.POST).mockResolvedValue({ error: { message: "This order was just canceled." }, response: { status: 409 } } as never)
    renderPage()
    await screen.findByText("Products page")
    await poll()
    await user().click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept" }))
    await act(() => vi.advanceTimersByTimeAsync(10_500))

    const confirmation = screen.getByRole("alertdialog")
    expect(within(confirmation).getByText("This order was just canceled.")).toBeInTheDocument()
    await user().click(within(confirmation).getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })

  it("says when a held accept couldn't be sent, with Close, instead of waiting for ever", async () => {
    const order = vendorOrder()
    serve(inbox([]), inbox([order]))
    vi.mocked(api.POST).mockRejectedValue(new TypeError("Failed to fetch"))
    renderPage()
    await screen.findByText("Products page")
    await poll()
    await user().click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Accept" }))
    await act(() => vi.advanceTimersByTimeAsync(10_500))

    const confirmation = screen.getByRole("alertdialog")
    expect(within(confirmation).getByText("We couldn't send your accept. Check your connection, then accept it again.")).toBeInTheDocument()
    expect(within(confirmation).getByRole("button", { name: "Close" })).toBeEnabled()
  })

  it("closes an open alert when the customer cancels the order meanwhile", async () => {
    const order = vendorOrder()
    serve(inbox([]), inbox([order]), inbox([], { openCount: 0 }))
    renderPage()
    await screen.findByText("Products page")
    await poll()
    await screen.findByRole("alertdialog")
    await poll()

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(document.title).toBe("Products · Creavent")
  })

  it("shows the connection warning after two failed refreshes in a row, not after one", async () => {
    serve(inbox([]), new Error("offline"), inbox([]), new Error("offline"), new Error("offline"), inbox([]))
    renderPage()
    await screen.findByText("Products page")
    await poll()
    expect(screen.queryByText(/Can't reach Creavent/)).not.toBeInTheDocument()
    await poll()
    await poll()
    await poll()
    expect(screen.getByText("Can't reach Creavent. Check your connection. Orders may be waiting.")).toBeInTheDocument()
  })

  it("shows the connection warning when the phone itself is offline, where the query library would only pause", async () => {
    serve(inbox([]), new TypeError("Failed to fetch"))
    renderPage()
    await screen.findByText("Products page")
    act(() => onlineManager.setOnline(false))
    try {
      await poll()
      await poll()
      expect(screen.getByText("Can't reach Creavent. Check your connection. Orders may be waiting.")).toBeInTheDocument()
    } finally {
      act(() => onlineManager.setOnline(true))
    }
  })
})
