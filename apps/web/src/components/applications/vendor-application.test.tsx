import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { useUpload } from "@/lib/use-upload"
import { renderWithQuery } from "@/test-utils"
import { APPLICATION_ID, applyFormFixture, proofFixture, vendorApplicationFixture } from "./fixtures"
import { VendorApplicationPage, VendorApplicationsList } from "./vendor-application"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() } }))
vi.mock("@/lib/use-upload", () => ({ useUpload: vi.fn() }))

const upload = vi.fn()

const slotList = { currentSlotLabel: null, slotsRequested: 1, preferredSlotIds: [], vendorFloorPlanUrl: null, slotGroups: applyFormFixture().slotGroups, pricesHidden: false }

// The application, and the slot list an approved vendor without a slot loads.
function serve(data: unknown) {
  vi.mocked(api.GET).mockImplementation((async (path: string) => ({ data: path.endsWith("/slots") ? slotList : data, response: { status: 200 } })) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useUpload).mockReturnValue({ upload, pending: false, error: null })
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-11-12T04:00:00.000Z") })
})

describe("VendorApplicationPage (/vendor/applications/[id])", () => {
  it("shows the slot, the locked amount, and when to pay", async () => {
    serve(vendorApplicationFixture())
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByRole("heading", { name: "Bajada Christmas Flea" })).toBeInTheDocument()
    const slot = screen.getByRole("region", { name: "Your slot" })
    expect(within(slot).getByText("B-04")).toBeInTheDocument()
    expect(within(slot).getByText("₱1,500")).toBeInTheDocument()
    expect(within(slot).getByText("3 × 3 m, near the entrance")).toBeInTheDocument()
    expect(screen.getByText("Pay by Fri, Nov 13 · 9 AM")).toBeInTheDocument()
    expect(screen.getByText(/About 21 hours left/)).toBeInTheDocument()
  })

  it("lists the payment options with copy buttons, and the fraud notice", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(vendorApplicationFixture())
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const pay = await screen.findByRole("region", { name: "1. Send your payment" })
    expect(within(pay).getByText("0900 000 7720")).toBeInTheDocument()
    expect(within(pay).getByRole("link", { name: "Show GCash QR code" })).toHaveAttribute("href", "/api/files/q1")
    await user.click(within(pay).getByRole("button", { name: "Copy GCash number" }))
    expect(await navigator.clipboard.readText()).toBe("0900 000 7720")
    expect(screen.getByText(/Creavent doesn't hold or guarantee payments/)).toBeInTheDocument()
  })

  it("shows the progress timeline and the organizer's contact", async () => {
    serve(vendorApplicationFixture())
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const steps = await screen.findByRole("list", { name: "Progress" })
    const items = within(steps).getAllByRole("listitem")
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining("Applied"),
      expect.stringContaining("Approved"),
      expect.stringContaining("Slot B-04 assigned"),
      expect.stringContaining("Pay and upload proof"),
      expect.stringContaining("Slot reserved"),
    ])
    expect(items[3]).toHaveAttribute("aria-current", "step")
    const contact = screen.getByRole("region", { name: "Organizer" })
    expect(within(contact).getByText("Joanna Lim · 0900 000 7720")).toBeInTheDocument()
    expect(within(contact).getByText("sarisari@example.test")).toBeInTheDocument()
  })

  it("moves the timeline back to 'Slot assigned' after the vendor releases their slot", async () => {
    serve(vendorApplicationFixture({ status: "approved", assignment: { ...vendorApplicationFixture().assignment!, status: "released", archived: true } }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const steps = within(await screen.findByRole("list", { name: "Progress" })).getAllByRole("listitem")
    expect(steps[2]).toHaveTextContent("Slot assigned")
    expect(steps[2]).not.toHaveTextContent("B-04")
    expect(steps[2]).toHaveAttribute("aria-current", "step")
    expect(steps[3]).not.toHaveAttribute("aria-current")
  })

  it("shows the preferred slot and the next step before a slot is assigned", async () => {
    serve(vendorApplicationFixture({ status: "submitted", decidedAt: null, assignment: null, preferredSlots: [{ id: "5a000000-0000-4000-8000-000000000005", label: "A-05", state: "open" }] }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("Waiting for the organizer to review your application.")).toBeInTheDocument()
    expect(await screen.findByRole("region", { name: "Pick a preferred slot" })).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "1. Send your payment" })).not.toBeInTheDocument()
  })

  it("shows the organizer's note on a declined application, with Apply again", async () => {
    serve(vendorApplicationFixture({ status: "declined", decisionNote: "Full this time", assignment: null }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("The organizer declined your application.")).toBeInTheDocument()
    expect(screen.getByText("Full this time")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Apply again" })).toHaveAttribute("href", "/vendor/events/bajada-christmas-flea/apply")
  })

  it("says the vendor is confirmed once the slot is reserved, with the ingress details", async () => {
    serve(vendorApplicationFixture({ status: "reserved", assignment: { ...vendorApplicationFixture().assignment!, status: "reserved", paymentStatus: "approved", reservedAt: "2026-11-12T03:00:00.000Z" } }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("You're confirmed. Slot B-04 is yours.")).toBeInTheDocument()
    expect(screen.getByText("From 3 PM, Gate 2")).toBeInTheDocument()
  })

  it("says when the application isn't found", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: undefined, response: { status: 404 } } as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("Application not found")).toBeInTheDocument()
  })
})

describe("Proof of payment", () => {
  it("uploads the screenshot with the option paid with, the amount sent, and a reference", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(vendorApplicationFixture())
    vi.mocked(api.POST).mockResolvedValue({ data: vendorApplicationFixture(), response: { status: 201 } } as never)
    upload.mockResolvedValue({ id: "f2000000-0000-4000-8000-000000000001", purpose: "payment_proof", url: "/api/files/f2", width: 800, height: 1600 })
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const section = await screen.findByRole("region", { name: "2. Upload your proof of payment" })
    expect(within(section).getByLabelText("Amount sent")).toHaveValue("1500")
    await user.upload(within(section).getByLabelText(/choose a file/i), new File(["x"], "receipt.png", { type: "image/png" }))
    await user.click(within(section).getByRole("radio", { name: /BPI bank transfer/ }))
    await user.type(within(section).getByLabelText(/Reference number/), "BPI-123")
    await user.click(within(section).getByRole("button", { name: "Submit proof" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/applications/{id}/proofs", {
      params: { path: { id: APPLICATION_ID } },
      body: { fileId: "f2000000-0000-4000-8000-000000000001", paymentMethodId: "m0000000-0000-4000-8000-000000000002", amountClaimed: 1500, referenceNumber: "BPI-123" },
    })
  })

  it("asks for the screenshot and the option paid with", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(vendorApplicationFixture())
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    await user.click(await screen.findByRole("button", { name: "Submit proof" }))

    expect(await screen.findByText("Add a screenshot of your payment")).toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalled()
  })

  it("says the proof is with the organizer while it waits", async () => {
    serve(vendorApplicationFixture({ assignment: { ...vendorApplicationFixture().assignment!, paymentStatus: "submitted", proofs: [proofFixture()] } }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("Your proof is with the organizer. We'll email you when they review it.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Submit proof" })).not.toBeInTheDocument()
  })

  it("shows why a proof was rejected and asks for a new one", async () => {
    serve(
      vendorApplicationFixture({
        assignment: { ...vendorApplicationFixture().assignment!, paymentStatus: "rejected", proofs: [proofFixture({ status: "rejected", rejectionReason: "Short by ₱100" })] },
      })
    )
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("The organizer couldn't approve your last proof: Short by ₱100")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Submit proof" })).toBeInTheDocument()
  })
})

describe("Release and removal", () => {
  it("releases an assigned slot after a confirm step", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(vendorApplicationFixture())
    vi.mocked(api.POST).mockResolvedValue({ data: vendorApplicationFixture({ status: "approved", assignment: null }), response: { status: 201 } } as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    await user.click(await screen.findByRole("button", { name: /Release slot B-04/ }))
    const dialog = screen.getByRole("dialog", { name: "Release slot B-04?" })
    expect(within(dialog).getByText(/contact the organizer, who can assign it to you again/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Release slot" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/applications/{id}/release", { params: { path: { id: APPLICATION_ID } } })
  })

  it("refreshes the dashboard and applications list after a release", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
    client.setQueryData(["vendor-dashboard"], { cached: true })
    client.setQueryData(["vendor-applications"], { cached: true })
    serve(vendorApplicationFixture())
    const released = { data: vendorApplicationFixture({ status: "approved", assignment: null }), response: { status: 201 } }
    vi.mocked(api.POST).mockImplementation(async () => {
      serve(released.data)
      return released as never
    })
    render(
      <QueryClientProvider client={client}>
        <VendorApplicationPage id={APPLICATION_ID} />
      </QueryClientProvider>
    )

    await user.click(await screen.findByRole("button", { name: /Release slot B-04/ }))
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Release slot" }))
    await screen.findByText(/You're approved/)

    expect(client.getQueryState(["vendor-dashboard"])?.isInvalidated).toBe(true)
    expect(client.getQueryState(["vendor-applications"])?.isInvalidated).toBe(true)
  })

  it("tells a vendor with a reserved slot to contact the organizer instead", async () => {
    serve(vendorApplicationFixture({ status: "reserved", assignment: { ...vendorApplicationFixture().assignment!, status: "reserved", paymentStatus: "approved" } }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("Can't make it? Contact the organizer. They decide under their policy.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Release slot/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Change of plans?" })).not.toBeInTheDocument()
  })

  it("keeps the payment records readable after removal", async () => {
    serve(
      vendorApplicationFixture({
        status: "removed",
        removalNote: "Agreed cancellation",
        assignment: { ...vendorApplicationFixture().assignment!, status: "removed", archived: true, proofs: [proofFixture({ status: "approved", archived: true })] },
      })
    )
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("Agreed cancellation")).toBeInTheDocument()
    const records = screen.getByRole("region", { name: "Payment records" })
    expect(within(records).getByRole("link", { name: /Screenshot sent/ })).toHaveAttribute("href", "/api/files/proof1")
  })
})

describe("Payment records from an earlier slot", () => {
  it("keeps proofs from a released slot readable next to the new slot", async () => {
    serve(vendorApplicationFixture({ pastProofs: [proofFixture({ id: "p-old", status: "rejected", archived: true, fileUrl: "/api/files/old" })] }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const records = await screen.findByRole("region", { name: "Payment records" })
    expect(within(records).getByRole("link", { name: /Screenshot sent/ })).toHaveAttribute("href", "/api/files/old")
  })
})

describe("Reapplying after removal", () => {
  it("says the vendor can't reapply when the organizer blocked it", async () => {
    serve(vendorApplicationFixture({ status: "removed", canReapply: false, removalNote: "No payment", assignment: null }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("You can't reapply to this event.")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Apply again" })).not.toBeInTheDocument()
  })

  it("offers Apply again when the organizer allows it", async () => {
    serve(vendorApplicationFixture({ status: "removed", canReapply: true, assignment: null }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByText("The organizer lets you apply to this event again.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Apply again" })).toHaveAttribute("href", "/vendor/events/bajada-christmas-flea/apply")
  })
})

describe("Change of plans", () => {
  const applied = () =>
    vendorApplicationFixture({ status: "approved", assignment: null, preferredSlots: [{ id: "5a000000-0000-4000-8000-000000000005", label: "A-05", state: "open" }] })

  it("lets an approved vendor change or clear the preferred slot", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(applied())
    vi.mocked(api.PUT).mockResolvedValue({ data: vendorApplicationFixture({ status: "approved", assignment: null }), response: { status: 200 } } as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const card = await screen.findByRole("region", { name: "Pick a preferred slot" })
    expect(within(card).queryByRole("link", { name: /slot/i })).not.toBeInTheDocument()
    await user.click(await within(card).findByRole("button", { name: "Clear pick" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/applications/{id}/preference", { params: { path: { id: APPLICATION_ID } }, body: { preferredSlotIds: [] } })
  })

  it("lets an applied or approved vendor withdraw after confirming", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(applied())
    vi.mocked(api.POST).mockResolvedValue({ data: { id: APPLICATION_ID }, response: { status: 201 } } as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    await user.click(await screen.findByRole("button", { name: "Withdraw application" }))
    const dialog = screen.getByRole("dialog", { name: "Withdraw from Bajada Christmas Flea?" })
    await user.click(within(dialog).getByRole("button", { name: "Withdraw" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/applications/{id}/withdraw", { params: { path: { id: APPLICATION_ID } } })
  })

  it("offers pick another slot, release, or withdraw while a slot is unpaid", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve(vendorApplicationFixture())
    vi.mocked(api.POST).mockResolvedValue({ data: { id: APPLICATION_ID }, response: { status: 201 } } as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const plans = await screen.findByRole("region", { name: "Change of plans?" })
    expect(within(plans).getByRole("link", { name: /Pick another slot/ })).toHaveAttribute("href", `/vendor/applications/${APPLICATION_ID}/slot`)
    expect(within(plans).getByRole("button", { name: /Release slot B-04/ })).toBeInTheDocument()
    await user.click(within(plans).getByRole("button", { name: /Withdraw from this event/ }))
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/applications/{id}/withdraw", { params: { path: { id: APPLICATION_ID } } })
  })

  it("treats several slots as one: shown together, released together", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const base = vendorApplicationFixture()
    serve(
      vendorApplicationFixture({
        slotsRequested: 2,
        assignment: {
          ...base.assignment!,
          slotLabel: "A-06, A-07",
          amountDue: 1600,
          slots: [
            { label: "A-06", sizeLabel: "2 × 2 m", note: null, price: 800 },
            { label: "A-07", sizeLabel: "2 × 2 m", note: null, price: 800 },
          ],
        },
      })
    )
    vi.mocked(api.POST).mockResolvedValue({ data: vendorApplicationFixture({ status: "approved", assignment: null }), response: { status: 201 } } as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const card = await screen.findByRole("region", { name: "Your slots" })
    expect(card).toHaveTextContent("A-06, A-07")
    expect(card).toHaveTextContent("2 slots · 2 × 2 m each")
    expect(card).toHaveTextContent("locked when these slots were assigned to you")
    expect(screen.getByText(/may give the slots to someone else/)).toBeInTheDocument()
    const plans = screen.getByRole("region", { name: "Change of plans?" })
    expect(within(plans).getByRole("link", { name: /Pick other slots/ })).toBeInTheDocument()
    await user.click(within(plans).getByRole("button", { name: /Release slots A-06, A-07/ }))
    const dialog = screen.getByRole("dialog", { name: "Release slots A-06, A-07?" })
    expect(dialog).toHaveTextContent("Both slots open for other vendors")
    await user.click(within(dialog).getByRole("button", { name: "Release slots" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/applications/{id}/release", { params: { path: { id: APPLICATION_ID } } })
  })

  // The organizer switched to assigning: earlier picks stay readable.
  it("lists every preferred slot when the vendor asked for several", async () => {
    serve(
      vendorApplicationFixture({
        status: "approved",
        assignment: null,
        slotsRequested: 2,
        event: { ...vendorApplicationFixture().event, preferredSlots: false },
        preferredSlots: [
          { id: "5a000000-0000-4000-8000-000000000005", label: "A-05", state: "open" },
          { id: "5a000000-0000-4000-8000-000000000006", label: "A-06", state: "taken" },
        ],
      })
    )
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const pref = await screen.findByRole("region", { name: "Preferred slots" })
    expect(pref).toHaveTextContent("You asked for 2 slots.")
    expect(pref).toHaveTextContent("A-05 · Open")
    expect(pref).toHaveTextContent("A-06 · Taken")
  })

  it("doesn't offer another slot when the organizer assigns slots", async () => {
    serve(vendorApplicationFixture({ event: { ...vendorApplicationFixture().event, preferredSlots: false } }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    await screen.findByRole("region", { name: "Change of plans?" })
    expect(screen.queryByRole("link", { name: /Pick another slot/ })).not.toBeInTheDocument()
  })
})

// Approval is when the vendor can see slot prices (docs/event-shop/02 P1).
describe("Slot prices after approval", () => {
  const approved = (overrides: Parameters<typeof vendorApplicationFixture>[0] = {}) => vendorApplicationFixture({ status: "approved", assignment: null, ...overrides })

  type Slot = (typeof slotList.slotGroups)[number]["slots"][number]
  const slot = (n: number, overrides: Partial<Slot> = {}): Slot => ({ id: `5b000000-0000-4000-8000-00000000000${n}`, label: `A-0${n}`, sizeLabel: "2 × 2 m", note: null, price: 800, taken: false, ...overrides })

  const assigns = () => ({ ...vendorApplicationFixture().event, preferredSlots: false })

  // Opens the approved application with these sections in its slot list, where
  // the organizer assigns slots: the list is read only.
  async function priceList(slotGroups: unknown, overrides: Parameters<typeof vendorApplicationFixture>[0] = {}) {
    vi.mocked(api.GET).mockImplementation((async (path: string) => ({
      data: path.endsWith("/slots") ? { ...slotList, slotGroups } : approved({ event: assigns(), ...overrides }),
      response: { status: 200 },
    })) as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)
    const prices = await screen.findByRole("region", { name: "Slot prices" })
    await within(prices).findAllByRole("button")
    return prices
  }
  const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const items = (list: HTMLElement) => within(list).getAllByRole("listitem").map((i) => i.textContent)

  it("shows each section's price, size, and open count without opening it", async () => {
    const prices = await priceList(slotList.slotGroups)

    const walkway = within(prices).getByRole("button", { name: /Main walkway/ })
    expect(walkway).toHaveTextContent("2 × 2 m")
    expect(walkway).toHaveTextContent("1 of 2 open")
    expect(walkway).toHaveTextContent("₱800")
    expect(walkway).toHaveAttribute("aria-expanded", "false")
    expect(within(prices).getByRole("button", { name: /Entrance/ })).toHaveTextContent("₱1,500")
    expect(within(prices).queryByRole("list")).not.toBeInTheDocument()
  })

  it("shows a section's slots when tapped, one section at a time", async () => {
    const prices = await priceList(slotList.slotGroups)

    await user().click(within(prices).getByRole("button", { name: /Main walkway/ }))
    expect(items(within(prices).getByRole("list", { name: "Main walkway" }))).toEqual(["A-01, open", "A-02, taken"])

    await user().click(within(prices).getByRole("button", { name: /Entrance/ }))
    expect(items(within(prices).getByRole("list", { name: "Entrance" }))).toEqual(["B-01, open"])
    expect(within(prices).queryByRole("list", { name: "Main walkway" })).not.toBeInTheDocument()

    await user().click(within(prices).getByRole("button", { name: /Entrance/ }))
    expect(within(prices).queryByRole("list")).not.toBeInTheDocument()
  })

  it("opens the section with the vendor's pick, and marks it", async () => {
    const prices = await priceList(slotList.slotGroups, { preferredSlots: [{ id: "5a000000-0000-4000-8000-000000000003", label: "B-01", state: "open" }] })

    expect(within(prices).getByRole("button", { name: /Entrance/ })).toHaveAttribute("aria-expanded", "true")
    expect(items(within(prices).getByRole("list", { name: "Entrance" }))).toEqual(["B-01, your pick"])
    expect(prices).toHaveTextContent("Filled: your pick.")
  })

  it("groups a section's slots by what they cost where they differ, cheapest first and unpriced last", async () => {
    const prices = await priceList([
      { name: "Main walkway", slots: [slot(1, { price: null }), slot(2, { price: 1000, note: "Corner" }), slot(3), slot(4)] },
    ])

    const row = within(prices).getByRole("button", { name: /Main walkway/ })
    expect(row).toHaveTextContent("₱800 to ₱1,000")
    expect(row).toHaveTextContent("2 prices")
    await user().click(row)

    expect(within(prices).getAllByRole("list").map((l) => l.getAttribute("aria-label"))).toEqual(["2 × 2 m, ₱800", "2 × 2 m · Corner, ₱1,000", "2 × 2 m, Price to follow"])
    expect(items(within(prices).getByRole("list", { name: "2 × 2 m, ₱800" }))).toEqual(["A-03, open", "A-04, open"])
    expect(prices).toHaveTextContent("2 × 2 m · Corner1 of 1 open₱1,000")
  })

  // Past four kinds, a header for each would outgrow the tiles.
  it("puts the price on each tile when a section has more than four kinds of slot", async () => {
    const prices = await priceList([
      { name: "Main walkway", slots: [slot(1), slot(2, { price: 900 }), slot(3, { price: 1000 }), slot(4, { price: 1100 }), slot(5, { price: 1200, note: "Corner" }), slot(6, { price: null })] },
    ])

    await user().click(within(prices).getByRole("button", { name: /Main walkway/ }))

    expect(items(within(prices).getByRole("list", { name: "Main walkway" }))).toEqual(["A-01₱800, open", "A-02₱900, open", "A-03₱1,000, open", "A-04₱1,100, open", "A-05₱1,200, open", "A-06TBA, open"])
    expect(prices).toHaveTextContent("2 × 2 m: A-01, A-02, A-03, A-04, A-06")
    expect(prices).toHaveTextContent("2 × 2 m · Corner: A-05")
  })

  it("says the price is to follow where a section has none", async () => {
    const prices = await priceList([{ name: "Main walkway", slots: [slot(1, { price: null })] }])

    expect(within(prices).getByRole("button", { name: /Main walkway/ })).toHaveTextContent("Price to follow")
  })

  it("lists them where the organizer assigns slots too", async () => {
    serve(approved({ event: { ...vendorApplicationFixture().event, preferredSlots: false } }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    expect(await screen.findByRole("region", { name: "Slot prices" })).toBeInTheDocument()
    expect(screen.getByText("You're approved, and you can now see slot prices. The organizer assigns your slot next. No slot assigned yet.")).toBeInTheDocument()
    expect(screen.queryByText(/You can now pick/)).not.toBeInTheDocument()
  })

  it("asks for a preferred slot, or a check of the one picked", async () => {
    serve(approved())
    const { unmount } = renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)
    expect(await screen.findByText("You're approved, and you can now see slot prices. Pick a preferred slot. The organizer assigns your slot next.")).toBeInTheDocument()
    unmount()

    serve(approved({ preferredSlots: [{ id: "5a000000-0000-4000-8000-000000000005", label: "A-05", state: "open" }] }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)
    expect(await screen.findByText("You're approved, and you can now see slot prices. Check your preferred slot. The organizer assigns your slot next.")).toBeInTheDocument()
  })

  it("shows no price list before approval, with a slot, or on a hidden event", async () => {
    for (const application of [
      vendorApplicationFixture({ status: "submitted", decidedAt: null, assignment: null, pricesHidden: true }),
      vendorApplicationFixture(),
      approved({ event: { ...vendorApplicationFixture().event, hidden: true } }),
    ]) {
      serve(application)
      const { unmount } = renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)
      await screen.findByRole("heading", { name: "Bajada Christmas Flea" })
      expect(screen.queryByRole("region", { name: /Slot prices|Pick .*preferred slot/ })).not.toBeInTheDocument()
      unmount()
    }
  })

  const waiting = (overrides: Parameters<typeof vendorApplicationFixture>[0] = {}) =>
    vendorApplicationFixture({ status: "submitted", decidedAt: null, assignment: null, pricesHidden: true, ...overrides })

  it("leaves the preferred slot for after approval where prices are private", async () => {
    serve(waiting())
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const pref = await screen.findByRole("region", { name: "Preferred slot" })
    expect(pref).toHaveTextContent("Pick your preferred slot after you're approved, when you can see prices.")
    expect(within(pref).queryByRole("link")).not.toBeInTheDocument()
    expect(pref).not.toHaveTextContent("No preference")
  })

  // Picked before the organizer made prices private: it can still be cleared.
  it("lets a waiting vendor clear an earlier pick, not change it", async () => {
    serve(waiting({ preferredSlots: [{ id: "5a000000-0000-4000-8000-000000000005", label: "A-05", state: "open" }] }))
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)

    const pref = await screen.findByRole("region", { name: "Preferred slot" })
    expect(within(pref).getByRole("button", { name: "No preference" })).toBeInTheDocument()
    expect(within(pref).queryByRole("link")).not.toBeInTheDocument()
  })
})

// Where vendors choose, they pick on the slot card itself (docs/event-shop/02 P1).
describe("Picking a slot on the application page", () => {
  const A01 = "5a000000-0000-4000-8000-000000000001"
  const A02 = "5a000000-0000-4000-8000-000000000002"
  const B01 = "5a000000-0000-4000-8000-000000000003"
  const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const approved = (overrides: Parameters<typeof vendorApplicationFixture>[0] = {}) => vendorApplicationFixture({ status: "approved", assignment: null, ...overrides })
  const pick = (id: string, label: string, state: "open" | "taken" = "open") => ({ id, label, state })

  // The page, answering a save with the application as it is after it.
  async function show(application = approved(), { slotGroups = slotList.slotGroups, after = application, title = "Pick a preferred slot" } = {}) {
    let current = application
    vi.mocked(api.GET).mockImplementation((async (path: string) => ({ data: path.endsWith("/slots") ? { ...slotList, slotGroups } : current, response: { status: 200 } })) as never)
    vi.mocked(api.PUT).mockImplementation((async () => {
      current = after
      return { data: after, response: { status: 200 } }
    }) as never)
    renderWithQuery(<VendorApplicationPage id={APPLICATION_ID} />)
    const card = await screen.findByRole("region", { name: title })
    await within(card).findByRole("button", { name: /Main walkway/ })
    return card
  }
  const saved = (ids: string[]) => ["/api/vendor/applications/{id}/preference", { params: { path: { id: APPLICATION_ID } }, body: { preferredSlotIds: ids } }]

  it("says the vendor can now pick here, with the first section open and nothing to save yet", async () => {
    const card = await show()

    expect(card).toHaveTextContent("You can now pick your slot here. Open a section and tap an open slot. Your pick isn't reserved until the organizer assigns it.")
    expect(within(card).getByRole("button", { name: /Main walkway/ })).toHaveAttribute("aria-expanded", "true")
    expect(within(card).getByRole("button", { name: "A-01, open, ₱800" })).toHaveAttribute("aria-pressed", "false")
    expect(within(card).getByRole("button", { name: "A-02, taken, ₱800" })).toBeDisabled()
    expect(card).toHaveTextContent("No preference. The organizer picks a slot for you.")
    expect(within(card).queryByRole("button", { name: /^Prefer|Clear/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Preferred slot" })).not.toBeInTheDocument()
  })

  it("saves a pick only when asked to", async () => {
    const card = await show(approved(), { after: approved({ preferredSlots: [pick(A01, "A-01")] }) })

    await user().click(within(card).getByRole("button", { name: "A-01, open, ₱800" }))
    expect(within(card).getByRole("button", { name: "A-01, your pick, ₱800" })).toHaveAttribute("aria-pressed", "true")
    expect(card).toHaveTextContent("Not saved yetA-01 · ₱800")
    expect(api.PUT).not.toHaveBeenCalled()
    await user().click(within(card).getByRole("button", { name: "Prefer A-01" }))

    expect(api.PUT).toHaveBeenCalledWith(...saved([A01]))
    expect(await within(card).findByRole("button", { name: "Clear pick" })).toBeInTheDocument()
    expect(card).toHaveTextContent("Saved pickA-01 · ₱800")
    expect(card).toHaveTextContent("You can change your pick here.")
  })

  it("keeps the pick in view across sections, and replaces it when one slot was asked for", async () => {
    const card = await show()

    await user().click(within(card).getByRole("button", { name: "A-01, open, ₱800" }))
    await user().click(within(card).getByRole("button", { name: /Entrance/ }))
    expect(card).toHaveTextContent("Not saved yetA-01 · ₱800")
    await user().click(within(card).getByRole("button", { name: "B-01, open, ₱1,500" }))

    expect(within(card).getByRole("button", { name: "Prefer B-01" })).toBeInTheDocument()
  })

  it("picks up to as many slots as the vendor asked for, with the total", async () => {
    const card = await show(approved({ slotsRequested: 2 }), {
      title: "Pick preferred slots",
      slotGroups: [{ name: "Main walkway", slots: [...applyFormFixture().slotGroups[0].slots.slice(0, 1), ...applyFormFixture().slotGroups[1].slots, { id: A02, label: "A-03", sizeLabel: "2 × 2 m", note: null, price: 800, taken: false }] }],
    })

    expect(card).toHaveTextContent("You can now pick your slots here, up to 2.")
    await user().click(within(card).getByRole("button", { name: "A-01, open, ₱800" }))
    await user().click(within(card).getByRole("button", { name: "B-01, open, ₱1,500" }))
    // Full: a third pick waits until one is unpicked.
    await user().click(within(card).getByRole("button", { name: "A-03, open, ₱800" }))

    expect(card).toHaveTextContent("2 of 2 picked. Tap a pick to change it.")
    expect(card).toHaveTextContent("A-01, B-01 · ₱2,300")
    await user().click(within(card).getByRole("button", { name: "Prefer A-01, B-01" }))
    expect(api.PUT).toHaveBeenCalledWith(...saved([A01, B01]))
  })

  it("clears a pick by tapping it again and saving", async () => {
    const card = await show(approved({ preferredSlots: [pick(B01, "B-01")] }), { after: approved() })

    await user().click(within(card).getByRole("button", { name: "B-01, your pick, ₱1,500" }))
    expect(card).toHaveTextContent("No preference. Save to clear your pick.")
    await user().click(within(card).getByRole("button", { name: "Clear pick" }))

    expect(api.PUT).toHaveBeenCalledWith(...saved([]))
  })

  it("says when an earlier pick has been taken", async () => {
    const card = await show(approved({ preferredSlots: [pick(A02, "A-02", "taken")] }))

    expect(card).toHaveTextContent("A-02 is taken now.")
    expect(within(card).queryByRole("button", { name: /^Prefer/ })).not.toBeInTheDocument()
  })

  it("shows the API's reason when the pick is refused", async () => {
    const card = await show()
    vi.mocked(api.PUT).mockResolvedValue({ error: { message: "Pick an open slot, or No preference" }, response: { status: 400 } } as never)

    await user().click(within(card).getByRole("button", { name: "A-01, open, ₱800" }))
    await user().click(within(card).getByRole("button", { name: "Prefer A-01" }))

    expect(await within(card).findByRole("alert")).toHaveTextContent("Pick an open slot")
    expect(within(card).getByRole("button", { name: "Prefer A-01" })).toBeEnabled()
  })

  it("links the floor plan, and lets a waiting vendor pick where everyone sees prices", async () => {
    const card = await show(approved({ status: "submitted", decidedAt: null, event: { ...vendorApplicationFixture().event, vendorFloorPlanUrl: "/api/files/plan" } }))

    expect(within(card).getByRole("link", { name: "Floor plan" })).toHaveAttribute("href", "/api/files/plan")
    expect(within(card).getByRole("button", { name: "A-01, open, ₱800" })).toBeEnabled()
  })
})

describe("VendorApplicationsList (/vendor/applications)", () => {
  it("lists each event with its status, slot, payment, and a link", async () => {
    serve({
      applications: [
        { id: APPLICATION_ID, event: vendorApplicationFixture().event, status: "slot_assigned", slotLabel: "B-04", amountDue: 1500, paymentStatus: "pending", deadlineAt: "2026-11-13T01:00:00.000Z", decisionNote: null },
      ],
    })
    renderWithQuery(<VendorApplicationsList />)

    const row = await screen.findByRole("article", { name: "Bajada Christmas Flea" })
    expect(within(row).getByText("Pay by Fri, Nov 13 · 9 AM")).toBeInTheDocument()
    expect(within(row).getByText("Slot B-04 · ₱1,500")).toBeInTheDocument()
    expect(within(row).getByText("Upload proof of payment")).toBeInTheDocument()
    expect(within(row).getByRole("link", { name: "Bajada Christmas Flea" })).toHaveAttribute("href", `/vendor/applications/${APPLICATION_ID}`)
  })

  it("keeps closed applications under Past and closed", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    serve({
      applications: [{ id: APPLICATION_ID, event: vendorApplicationFixture().event, status: "declined", slotLabel: null, amountDue: null, paymentStatus: null, deadlineAt: null, decisionNote: "Full" }],
    })
    renderWithQuery(<VendorApplicationsList />)

    expect(await screen.findByText("Nothing active right now.")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Past and closed/ }))
    expect(screen.getByRole("article", { name: "Bajada Christmas Flea" })).toHaveTextContent("Declined")
  })

  it("invites the vendor to browse when there are none", async () => {
    serve({ applications: [] })
    renderWithQuery(<VendorApplicationsList />)

    expect(await screen.findByText("No applications yet.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Browse events" })).toHaveAttribute("href", "/vendor/events")
  })
})
