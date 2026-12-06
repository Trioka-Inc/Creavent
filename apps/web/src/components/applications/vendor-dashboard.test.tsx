import { screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { EventShopProvider } from "@/lib/event-shop"
import { renderWithQuery } from "@/test-utils"
import { hostApproval, popupRow } from "@/components/popups/fixtures"
import { inbox, vendorOrder } from "@/components/vendor-orders/fixtures"
import { VendorOrdersProvider } from "@/components/vendor-orders/live"
import { APPLICATION_ID, vendorApplicationFixture } from "./fixtures"
import { VendorDashboardPage } from "./vendor-dashboard"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))
vi.mock("next/navigation", () => ({ usePathname: () => "/vendor", useRouter: () => ({ push: vi.fn() }) }))

const e = vendorApplicationFixture().event
const dashboard = {
  needsAction: [
    { applicationId: APPLICATION_ID, eventName: "Bajada Christmas Flea", startDate: "2026-12-12", slotLabel: "B-04", amountDue: 1500, deadlineAt: "2026-11-13T01:00:00.000Z", organizerName: "Sari-Sari Collective", paidTo: "GCash or Bank transfer", rejected: false },
  ],
  applications: [{ id: APPLICATION_ID, event: e, status: "slot_assigned", slotLabel: "B-04", amountDue: 1500, paymentStatus: "pending", deadlineAt: "2026-11-13T01:00:00.000Z", decisionNote: null }],
  nextEvent: {
    applicationId: "a0000000-0000-4000-8000-000000000009",
    event: { ...e, slug: "matina-night-flea", name: "Matina Night Flea", startDate: "2026-11-14", endDate: "2026-11-14", opensAt: "17:00", closesAt: "23:00" },
    slotLabel: "A-03",
    organizerName: "Sari-Sari Collective",
    organizerPhone: "0900 000 7720",
    ingressInfo: "From 3 PM, Gate 2",
    vendorFloorPlanUrl: "https://files.test/plan.webp",
  },
  productsNudge: null,
  openEvents: [{ slug: "lanang-holiday-flea", name: "Lanang Holiday Flea", startDate: "2026-12-18", endDate: "2026-12-20", applicationsCloseAt: "2026-12-10T23:59", applied: true }],
}

let summary: unknown = { host: hostApproval({ status: "approved" }), upcoming: [], total: 0 }

beforeEach(() => {
  vi.clearAllMocks()
  summary = { host: hostApproval({ status: "approved" }), upcoming: [], total: 0 }
  vi.mocked(api.GET).mockImplementation(((path: string) =>
    Promise.resolve({ data: path === "/api/vendor/popups/summary" ? summary : dashboard, response: { status: 200 } })) as never)
})

describe("VendorDashboardPage (/vendor)", () => {
  // docs/event-shop/02-flows-and-pages.md §3.3.
  it("asks for products when the vendor is confirmed at an announced market and lists none", async () => {
    vi.mocked(api.GET).mockImplementation(((path: string) =>
      Promise.resolve({ data: path === "/api/vendor/popups/summary" ? summary : { ...dashboard, needsAction: [], productsNudge: { eventName: "Lanang Holiday Flea" } }, response: { status: 200 } })) as never)
    renderWithQuery(<VendorDashboardPage />)

    const action = await screen.findByRole("region", { name: "Needs your action" })
    expect(within(action).getByText("Add products so customers can order from your booth at Lanang Holiday Flea.")).toBeInTheDocument()
    expect(within(action).getByRole("link", { name: "Add a product" })).toHaveAttribute("href", "/vendor/products/new")
    expect(within(action).queryByText("Nothing needs your action.")).not.toBeInTheDocument()
  })

  // A new order waits here too, with its countdown (02 §3.3).
  it("lists a new order with its time to answer and Open orders", async () => {
    const order = vendorOrder({ number: "ORD-0042", acceptBy: new Date(Date.now() + 192_000).toISOString(), serverTime: new Date().toISOString() })
    vi.mocked(api.GET).mockImplementation(((path: string) =>
      Promise.resolve({ data: path === "/api/vendor/orders" ? inbox([order], { serverTime: order.serverTime }) : path === "/api/vendor/popups/summary" ? summary : { ...dashboard, needsAction: [] }, response: { status: 200 } })) as never)
    renderWithQuery(
      <VendorOrdersProvider enabled>
        <VendorDashboardPage />
      </VendorOrdersProvider>
    )

    const action = await screen.findByRole("region", { name: "Needs your action" })
    const row = (await within(action).findByText("ORD-0042")).closest("p")
    expect(row?.textContent).toMatch(/^New order ORD-0042 · answer in 3:1\d$/)
    expect(within(action).getByRole("link", { name: "Open orders" })).toHaveAttribute("href", "/vendor/orders")
    expect(within(action).queryByText("Nothing needs your action.")).not.toBeInTheDocument()
  })

  it("leads with the payment that needs action", async () => {
    renderWithQuery(<VendorDashboardPage />)

    const action = await screen.findByRole("region", { name: "Needs your action" })
    expect(within(action).getByText("Pay ₱1,500 for slot B-04 at Bajada Christmas Flea")).toBeInTheDocument()
    expect(within(action).getByText(/Send it to Sari-Sari Collective by GCash or Bank transfer/)).toBeInTheDocument()
    expect(within(action).getByRole("link", { name: "Upload proof of payment" })).toHaveAttribute("href", `/vendor/applications/${APPLICATION_ID}`)
  })

  it("names several slots together", async () => {
    vi.mocked(api.GET).mockResolvedValue({
      data: { ...dashboard, needsAction: [{ ...dashboard.needsAction[0], slotLabel: "A-06, A-07", amountDue: 1600 }] },
      response: { status: 200 },
    } as never)
    renderWithQuery(<VendorDashboardPage />)

    const action = await screen.findByRole("region", { name: "Needs your action" })
    expect(within(action).getByText("Pay ₱1,600 for slots A-06, A-07 at Bajada Christmas Flea")).toBeInTheDocument()
  })

  it("shows the applications with their status and a link to all", async () => {
    renderWithQuery(<VendorDashboardPage />)

    const apps = await screen.findByRole("region", { name: "Applications" })
    expect(within(apps).getByText("Slot assigned")).toBeInTheDocument()
    expect(within(apps).getByRole("link", { name: "See all" })).toHaveAttribute("href", "/vendor/applications")
  })

  it("shows the next confirmed event with the slot, organizer, ingress, and floor plan", async () => {
    renderWithQuery(<VendorDashboardPage />)

    const next = await screen.findByRole("region", { name: "You're confirmed" })
    expect(within(next).getByText("Matina Night Flea")).toBeInTheDocument()
    expect(within(next).getByText(/Slot A-03/)).toBeInTheDocument()
    expect(within(next).getByText("Sari-Sari Collective · 0900 000 7720")).toBeInTheDocument()
    expect(within(next).getByText("From 3 PM, Gate 2")).toBeInTheDocument()
    expect(within(next).getByRole("link", { name: "View floor plan" })).toHaveAttribute("href", "https://files.test/plan.webp")
  })

  it("lists events open to vendors in the vendor's categories", async () => {
    renderWithQuery(<VendorDashboardPage />)

    const open = await screen.findByRole("region", { name: "Open to vendors" })
    expect(within(open).getByRole("link", { name: "Lanang Holiday Flea" })).toHaveAttribute("href", "/events/lanang-holiday-flea")
    expect(within(open).getByText(/applied · closes Thu, Dec 10/)).toBeInTheDocument()
  })

  it("invites a new vendor to find events", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: { needsAction: [], applications: [], nextEvent: null, productsNudge: null, openEvents: [] }, response: { status: 200 } } as never)
    renderWithQuery(<VendorDashboardPage />)

    expect(await screen.findByText("Nothing needs your action.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Find events to join" })).toHaveAttribute("href", "/vendor/events")
  })

  it("shows the next pop-ups with their status and next step, and a line about host approval", async () => {
    summary = {
      host: hostApproval({ status: "pending_review" }),
      upcoming: [popupRow(), popupRow({ id: "e0000000-0000-4000-8000-000000000022", name: "Weekend rack", status: "draft", startDate: null, endDate: null, nextStep: "Set the dates and hours" })],
      total: 3,
    }
    renderWithQuery(<VendorDashboardPage />)

    const popups = await screen.findByRole("region", { name: "Your pop-ups" })
    expect(within(popups).getByRole("link", { name: "Lola's Ukay at Pandan Lane Café" })).toBeInTheDocument()
    expect(within(popups).getByText("Next: Set the dates and hours")).toBeInTheDocument()
    expect(within(popups).getByRole("link", { name: "See all" })).toHaveAttribute("href", "/vendor/popups")
    expect(within(popups).getByRole("link", { name: /Host approval: pending review/ })).toHaveAttribute("href", "/vendor/host-approval")
  })

  it("invites the vendor to host a pop-up when they have none", async () => {
    renderWithQuery(<VendorDashboardPage />)

    const popups = await screen.findByRole("region", { name: "Your pop-ups" })
    expect(within(popups).getByRole("link", { name: "Host a pop-up" })).toHaveAttribute("href", "/vendor/popups/new")
  })
})

// The beta hides the event shop (docs/beta-hidden-features.md, item 10).
describe("VendorDashboardPage while the event shop is off", () => {
  it("doesn't ask for products", async () => {
    vi.mocked(api.GET).mockImplementation(((path: string) =>
      Promise.resolve({ data: path === "/api/vendor/popups/summary" ? summary : { ...dashboard, needsAction: [], productsNudge: { eventName: "Lanang Holiday Flea" } }, response: { status: 200 } })) as never)
    renderWithQuery(
      <EventShopProvider enabled={false}>
        <VendorDashboardPage />
      </EventShopProvider>,
    )

    const action = await screen.findByRole("region", { name: "Needs your action" })
    expect(within(action).queryByRole("link", { name: "Add a product" })).not.toBeInTheDocument()
    expect(within(action).getByText("Nothing needs your action.")).toBeInTheDocument()
  })
})
