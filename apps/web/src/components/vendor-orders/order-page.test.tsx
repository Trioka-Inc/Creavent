import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { inbox, vendorOrder } from "./fixtures"
import { VendorOrdersProvider } from "./live"
import { VendorOrderPage } from "./order-page"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))
vi.mock("next/navigation", () => ({ usePathname: () => "/vendor/orders/x", useRouter: () => ({ push: vi.fn() }) }))
vi.mock("./sound", () => ({ playChime: vi.fn(), soundOn: () => false, turnOnSound: vi.fn(), resumeSound: vi.fn(), useSoundOn: () => false }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function serve(order: unknown) {
  vi.mocked(api.GET).mockImplementation(async (path: string) => ({ data: path === "/api/vendor/orders/{id}" ? order : inbox([]), response: { status: 200 } }) as never)
}

function renderPage(id: string) {
  return renderWithQuery(
    <VendorOrdersProvider enabled>
      <VendorOrderPage id={id} />
    </VendorOrdersProvider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

// /vendor/orders/[id] (docs/event-shop/02-flows-and-pages.md P6, §3.2).
describe("VendorOrderPage (/vendor/orders/[id])", () => {
  it("shows a new order with its countdown, the answer buttons, the money and the customer to call", async () => {
    const order = vendorOrder({ number: "ORD-0042", acceptBy: new Date(Date.now() + 4 * 60_000).toISOString(), serverTime: new Date().toISOString() })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByRole("heading", { level: 1, name: "ORD-0042" })).toBeInTheDocument()
    expect(screen.getByRole("timer")).toHaveTextContent(/Answer in 4:0\d|Answer in 3:59/)
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument()
    const money = screen.getByRole("region", { name: "Money" })
    expect(within(money).getByText("₱1,250")).toBeInTheDocument()
    expect(within(money).getByText("Creavent fee (10%)")).toBeInTheDocument()
    expect(within(money).getByText("₱125")).toBeInTheDocument()
    expect(within(money).getByText("₱1,125")).toBeInTheDocument()
    expect(within(money).getByText("Test mode. Nothing is paid out.")).toBeInTheDocument()
    expect(screen.getByText("For Ana, Buhangin, Davao City")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Call Ana" })).toHaveAttribute("href", "tel:+639000000003")
  })

  it("cancels an accepted order with a quick-pick reason", async () => {
    const order = vendorOrder({ status: "accepted", payBy: "2026-12-19T11:12:00.000Z" })
    serve(order)
    vi.mocked(api.POST).mockResolvedValue({ data: { ...order, status: "canceled", canceledBy: "vendor", cancelReason: "Accepted by mistake" }, response: { status: 200 } } as never)
    renderPage(order.id)

    expect(await screen.findByText("Waiting for payment. Set the items aside until 7:12 PM.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Cancel order" }))
    const sheet = await screen.findByRole("dialog")
    await userEvent.click(within(sheet).getByRole("radio", { name: "Accepted by mistake" }))
    await userEvent.click(within(sheet).getByRole("button", { name: "Cancel order" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/orders/{id}/cancel", { params: { path: { id: order.id } }, body: { reason: "Accepted by mistake" } })
    expect(await screen.findByText("Canceled by you")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument()
  })

  it("asks for a reason before canceling", async () => {
    const order = vendorOrder({ status: "accepted" })
    serve(order)
    renderPage(order.id)
    await userEvent.click(await screen.findByRole("button", { name: "Cancel order" }))
    const sheet = await screen.findByRole("dialog")
    await userEvent.click(within(sheet).getByRole("button", { name: "Cancel order" }))
    expect(within(sheet).getByText("Pick a reason")).toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalled()
  })

  it("explains an ended order and has no actions", async () => {
    const order = vendorOrder({ status: "declined", declineReason: "out_of_stock" })
    serve(order)
    renderPage(order.id)
    expect(await screen.findByText("Declined")).toBeInTheDocument()
    expect(screen.getByText("You declined it: Out of stock.")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  // The rider coming and picking up (02 P6, P8): who to hand it to, and Call rider.
  const rider = { riderName: "Juan D.", riderPhone: "+639000000009", vehiclePlate: "ABC 1234", riderAssignedAt: "2026-12-19T11:20:00.000Z" }
  const paid = { status: "paid" as const, paidAt: "2026-12-19T11:09:00.000Z" }

  it("says when the rider is coming, with the plate and Call rider", async () => {
    const order = vendorOrder({ ...paid, delivery: { status: "rider_assigned", ...rider } })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("Rider coming")).toBeInTheDocument()
    expect(screen.getByText("Rider coming: Juan D. · ABC 1234. Hand the order to this rider.")).toBeInTheDocument()
    const section = screen.getByRole("region", { name: "Rider" })
    expect(within(section).getByText("0900 000 0009")).toBeInTheDocument()
    expect(within(section).getByRole("link", { name: "Call rider" })).toHaveAttribute("href", "tel:+639000000009")
  })

  it("says the rider picked it up", async () => {
    const order = vendorOrder({ ...paid, delivery: { status: "picked_up", ...rider, vehiclePlate: null } })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("Picked up")).toBeInTheDocument()
    expect(screen.getByText("Picked up by Juan D.")).toBeInTheDocument()
  })

  it("says it is paid and a rider is being booked, with no rider yet", async () => {
    const order = vendorOrder({ ...paid, delivery: { status: "needs_staff", riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: null } })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("Paid. Get it ready. We're booking a rider.")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Rider" })).not.toBeInTheDocument()
  })

  it("says there is a delivery problem when the rider was sent back, with no rider to hand it to", async () => {
    const order = vendorOrder({ ...paid, delivery: { status: "needs_staff", riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: rider.riderAssignedAt } })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("Delivery problem. We're booking another rider.")).toBeInTheDocument()
    expect(screen.getByText("Delivery problem")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Rider" })).not.toBeInTheDocument()
  })

  it("ends delivered, or not delivered with staff's reason, in the history", async () => {
    const order = vendorOrder({ status: "failed", failReason: "No rider found", history: [{ status: "paid", at: "2026-12-19T11:09:00.000Z" }, { status: "failed", at: "2026-12-19T11:40:00.000Z" }], delivery: { status: "failed", ...rider } })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("Not delivered: No rider found")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "History" })).getByText("Not delivered")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Rider" })).not.toBeInTheDocument()
  })

  // An order from several booths (05 §7.3).
  it("says the buyer ordered from several booths and pays once all have answered", async () => {
    const order = vendorOrder({ status: "accepted", waitingForOtherBooths: true, boothCount: 3, paymentOpensBy: "2026-12-19T11:07:00.000Z" })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("Accepted. The buyer ordered from 3 booths. They can pay once all have answered, by 7:07 PM at the latest.")).toBeInTheDocument()
  })

  it("says one rider collects from every booth", async () => {
    const order = vendorOrder({ ...paid, boothCount: 3, delivery: { status: "rider_assigned", ...rider } })
    serve(order)
    renderPage(order.id)

    expect(await screen.findByText("One rider collects from 3 booths.")).toBeInTheDocument()
  })

  it("closes its part as failed with a reason when it can't hand over, before pickup", async () => {
    const order = vendorOrder({ ...paid, boothCount: 2, canFailHandover: true })
    serve(order)
    vi.mocked(api.POST).mockResolvedValue({ data: { ...order, status: "failed", failReason: "Out of stock", canFailHandover: false }, response: { status: 200 } } as never)
    renderPage(order.id)

    await userEvent.click(await screen.findByRole("button", { name: "Can't hand it over" }))
    const sheet = await screen.findByRole("dialog", { name: `Can't hand over ${order.number}?` })
    expect(within(sheet).getByText("The buyer gets ₱1,250 back. The rest of their order still goes out.")).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole("radio", { name: "Out of stock" }))
    await userEvent.click(within(sheet).getByRole("button", { name: "Can't hand it over" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/orders/{id}/cannot-hand-over", { params: { path: { id: order.id } }, body: { reason: "Out of stock" } })
    expect(await screen.findByText("Not delivered: Out of stock")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Can't hand it over" })).not.toBeInTheDocument()
  })
})
