import type { AdminRefund } from "@creavent/shared"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { RefundsPage } from "./refunds"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

// A booth that couldn't hand over: Thrift Tita's ₱600 is owed back to Rina (05 §4.5).
function refund(overrides: Partial<AdminRefund> = {}): AdminRefund {
  return {
    id: "f1000000-0000-4000-8000-000000000001",
    kind: "booth_failed",
    amount: 600,
    status: "due",
    reason: "Sold out",
    marketOrderId: "a1000000-0000-4000-8000-000000000042",
    marketOrderNumber: "MKT-0042",
    orderNumber: "ORD-0043",
    shopName: "Thrift Tita",
    eventName: "Lanang Holiday Flea",
    consumerName: "Rina Villanueva",
    paymentMethod: "paymaya",
    createdAt: "2026-12-19T11:20:00.000Z",
    refundedAt: null,
    refundedByName: null,
    note: null,
    ...overrides,
  }
}

let byView: Record<string, AdminRefund[]>
beforeEach(() => {
  vi.clearAllMocks()
  byView = { due: [refund()], refunded: [refund({ id: "f1000000-0000-4000-8000-000000000002", kind: "delivery_failed", amount: 1330, status: "refunded", orderNumber: null, shopName: null, marketOrderNumber: "MKT-0040", refundedAt: "2026-12-19T12:00:00.000Z", refundedByName: "Glenn Staff", note: "Refunded in the Maya sandbox" })] }
  vi.mocked(api.GET).mockImplementation((async (_path: string, init: { params: { query: { view: string } } }) => ({ data: { refunds: byView[init.params.query.view] }, response: { status: 200 } })) as never)
})

// /admin/refunds (05 §7.4): what is owed back after something failed, and staff's record that it was handled.
describe("RefundsPage (/admin/refunds)", () => {
  it("lists the refunds due with the amount, why, the order, the booth and the shopper", async () => {
    renderWithQuery(<RefundsPage />)

    const card = await screen.findByRole("article", { name: "MKT-0042 · ₱600" })
    expect(within(card).getByText("A booth couldn't hand over: Sold out")).toBeInTheDocument()
    expect(within(card).getByText("ORD-0043 · Thrift Tita · Lanang Holiday Flea")).toBeInTheDocument()
    expect(within(card).getByText("To Rina Villanueva · Maya Wallet")).toBeInTheDocument()
    expect(screen.getByText("Test mode: no money moves. Record a refund once it's handled in the Maya sandbox.")).toBeInTheDocument()
  })

  it("records a refund with a note, and it leaves the list", async () => {
    vi.mocked(api.POST).mockImplementation((async () => {
      byView.due = []
      return { data: { ok: true }, response: { status: 200 } }
    }) as never)
    renderWithQuery(<RefundsPage />)

    const card = await screen.findByRole("article", { name: "MKT-0042 · ₱600" })
    await userEvent.click(within(card).getByRole("button", { name: "Record refund" }))
    const dialog = await screen.findByRole("dialog", { name: "Record the ₱600 refund for MKT-0042?" })
    await userEvent.click(within(dialog).getByRole("button", { name: "Record refund" }))
    expect(within(dialog).getByText("Say how it was refunded")).toBeInTheDocument()
    await userEvent.type(within(dialog).getByRole("textbox", { name: "How it was refunded" }), "Refunded in the Maya sandbox")
    await userEvent.click(within(dialog).getByRole("button", { name: "Record refund" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/refunds/{id}/record", { params: { path: { id: "f1000000-0000-4000-8000-000000000001" } }, body: { note: "Refunded in the Maya sandbox" } })
    expect(await screen.findByText("No refunds due.")).toBeInTheDocument()
  })

  it("shows the recorded ones with who recorded them and their note", async () => {
    renderWithQuery(<RefundsPage />)
    await userEvent.click(await screen.findByRole("tab", { name: "Refunded" }))

    const card = await screen.findByRole("article", { name: "MKT-0040 · ₱1,330" })
    expect(within(card).getByText("The delivery failed")).toBeInTheDocument()
    expect(within(card).getByText(/^Recorded by Glenn Staff · /)).toBeInTheDocument()
    expect(within(card).getByText("Refunded in the Maya sandbox")).toBeInTheDocument()
    expect(within(card).queryByRole("button")).not.toBeInTheDocument()
  })
})
