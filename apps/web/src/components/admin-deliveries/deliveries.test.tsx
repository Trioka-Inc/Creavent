import type { AdminDelivery } from "@creavent/shared"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { DeliveriesConsole } from "./console"
import { DeliveryPage } from "./delivery-page"
import { adminDelivery, deliveries, deliveryRow, DELIVERY_ID, stop } from "./fixtures"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))

const replace = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  vi.mocked(useRouter).mockReturnValue({ push: vi.fn(), replace } as never)
})

// /admin/deliveries (docs/event-shop/02-flows-and-pages.md P9, §3.2).
describe("DeliveriesConsole (/admin/deliveries)", () => {
  function serve(byView: Record<string, unknown>) {
    vi.mocked(api.GET).mockImplementation((async (_path: string, init: { params: { query: { view: string } } }) => ({ data: byView[init.params.query.view], response: { status: 200 } })) as never)
  }

  it("lists the deliveries that need staff, with when they were paid, the booth, where to, the provider and the way in", async () => {
    serve({ needs_staff: deliveries([deliveryRow()], { active: 3 }) })
    renderWithQuery(<DeliveriesConsole />)

    const card = await screen.findByRole("article", { name: "ORD-0042" })
    expect(within(card).getByText("Paid 2 min ago")).toBeInTheDocument()
    expect(within(card).getByText("Lola's Ukay · K-01 (Covered court) · Kalachuchi Weekday Market")).toBeInTheDocument()
    expect(within(card).getByText("To Matina Crossing")).toBeInTheDocument()
    expect(within(card).getByText("Maxim, by staff")).toBeInTheDocument()
    expect(within(card).getByRole("link", { name: "ORD-0042" })).toHaveAttribute("href", `/admin/deliveries/${DELIVERY_ID}`)
    expect(screen.getByRole("tab", { name: "Needs staff 1" })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tab", { name: "In progress 3" })).toBeInTheDocument()
  })

  it("warns when a delivery has waited more than 5 minutes, and gives the reason one was sent back", async () => {
    serve({ needs_staff: deliveries([deliveryRow({ lastError: "The rider canceled" }, { paidAt: "2026-12-19T11:03:00.000Z" })]) })
    renderWithQuery(<DeliveriesConsole />)

    const card = await screen.findByRole("article", { name: "ORD-0042" })
    expect(within(card).getByText("Paid 8 min ago")).toHaveClass("text-warning-ink")
    expect(within(card).getByText("Sent back: The rider canceled")).toBeInTheDocument()
  })

  // B8: the test courier handed it over; its reason is the courier's, not a staff send-back (02 P9 step 2).
  it("gives a courier's handoff with the courier's reason and its tag", async () => {
    serve({ needs_staff: deliveries([deliveryRow({ provider: "test_courier", lastError: "The test courier found no rider." })]) })
    renderWithQuery(<DeliveriesConsole />)

    const card = await screen.findByRole("article", { name: "ORD-0042" })
    expect(within(card).getByText("The test courier found no rider.")).toBeInTheDocument()
    expect(within(card).queryByText(/Sent back/)).not.toBeInTheDocument()
    expect(within(card).getByText("Test courier")).toBeInTheDocument()
  })

  it("counts a long wait in hours", async () => {
    serve({ needs_staff: deliveries([deliveryRow({}, { paidAt: "2026-12-19T09:05:00.000Z" })]) })
    renderWithQuery(<DeliveriesConsole />)
    expect(within(await screen.findByRole("article", { name: "ORD-0042" })).getByText("Paid 2 h ago")).toBeInTheDocument()
  })

  it("shows the deliveries in progress with their status and rider", async () => {
    serve({ needs_staff: deliveries([], { active: 1 }), active: deliveries([deliveryRow({ status: "rider_assigned", riderName: "Juan D." })], { needsStaff: 0, active: 1 }) })
    renderWithQuery(<DeliveriesConsole />)

    expect(await screen.findByText("Nothing needs staff right now.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("tab", { name: "In progress 1" }))
    const card = await screen.findByRole("article", { name: "ORD-0042" })
    expect(within(card).getByText("Rider assigned")).toBeInTheDocument()
    expect(within(card).getByText("Rider Juan D.")).toBeInTheDocument()
  })

  it("says when it couldn't load", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: undefined, response: { status: 500 } } as never)
    renderWithQuery(<DeliveriesConsole />)
    expect(await screen.findByText("We couldn't load the deliveries. Refresh to try again.")).toBeInTheDocument()
  })
})

// /admin/deliveries/[id]: booking it in Maxim by hand (02 P9, 03 §4.2 to §4.4).
describe("DeliveryPage (/admin/deliveries/[id])", () => {
  let current: AdminDelivery
  function serve(d: AdminDelivery) {
    current = d
    vi.mocked(api.GET).mockImplementation((async () => ({ data: current, response: { status: 200 } })) as never)
  }
  function answer(next: AdminDelivery) {
    vi.mocked(api.POST).mockImplementation((async () => {
      current = next
      return { data: next, response: { status: 200 } }
    }) as never)
  }

  it("numbers the copy blocks in Maxim's order, with the fee charged and the parcel", async () => {
    serve(adminDelivery())
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    expect(await screen.findByRole("heading", { level: 1, name: "ORD-0042" })).toBeInTheDocument()
    for (const name of ["1 Pickup", "2 Drop-off", "3 Recipient phone", "4 Driver note"]) expect(screen.getByRole("region", { name })).toBeInTheDocument()
    const pickup = screen.getByRole("region", { name: "1 Pickup" })
    expect(within(pickup).getByText("Lola Reyes, +63 900 000 0001 (Lola's Ukay)")).toBeInTheDocument()
    expect(within(pickup).getByText("Booth K-01 (Covered court). Riders enter at Gate 2.")).toBeInTheDocument()
    expect(within(pickup).getByRole("link", { name: "Open map" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=7.07%2C125.61")
    expect(within(pickup).getByRole("link", { name: "Open map" })).toHaveAttribute("target", "_blank")
    expect(within(screen.getByRole("region", { name: "2 Drop-off" })).getByText("Note: Call when you're at the gate")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "4 Driver note" })).getByText(/^PICKUP: Lola Reyes/)).toBeInTheDocument()
    expect(screen.getByText("Charged ₱65 · 3.46 km")).toBeInTheDocument()
    expect(screen.getByText("3 items, non-food. Value ₱1,250.")).toBeInTheDocument()
  })

  it("copies the recipient phone as digits only, says so, and keeps it checked on this phone after a reload", async () => {
    const user = userEvent.setup()
    serve(adminDelivery())
    const { unmount } = renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const block = await screen.findByRole("region", { name: "3 Recipient phone" })
    expect(within(block).getByText("+63 900 000 0003")).toBeInTheDocument()
    await user.click(within(block).getByRole("button", { name: "Copy" }))

    expect(await navigator.clipboard.readText()).toBe("09000000003")
    expect(within(block).getByRole("button", { name: "Copied" })).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Copied the recipient phone")
    unmount()
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)
    expect(within(await screen.findByRole("region", { name: "3 Recipient phone" })).getByRole("button", { name: "Copied" })).toBeInTheDocument()
  })

  it("copies a pin as latitude, longitude", async () => {
    const user = userEvent.setup()
    serve(adminDelivery())
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await user.click(within(await screen.findByRole("region", { name: "2 Drop-off" })).getByRole("button", { name: "Copy coordinates" }))
    expect(await navigator.clipboard.readText()).toBe("7.060000, 125.590000")
  })

  it("saves the booking reference and the fare, then asks for the rider: one next step at a time", async () => {
    serve(adminDelivery())
    answer(adminDelivery({ status: "booked", externalRef: "MX-48213", fareAmount: 82.5, bookedAt: "2026-12-19T11:12:00.000Z" }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Save booking" }))
    expect(screen.getByText("Enter the Maxim booking reference")).toBeInTheDocument()
    expect(screen.getByText("Enter the fare")).toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText("Maxim booking reference"), "MX-48213")
    await userEvent.type(screen.getByLabelText("Fare"), "82.50")
    await userEvent.click(screen.getByRole("button", { name: "Save booking" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/deliveries/{id}/actions", { params: { path: { id: DELIVERY_ID } }, body: { action: "book", from: "needs_staff", externalRef: "MX-48213", fareAmount: 82.5 } })
    expect(await screen.findByRole("button", { name: "Save rider" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Save booking" })).not.toBeInTheDocument()
    expect(screen.getByText("MX-48213")).toBeInTheDocument()
    // The rider form now comes first, above the fold: focus goes to it, so staff needn't scroll up.
    await vi.waitFor(() => expect(screen.getByRole("group", { name: "Next step" })).toHaveFocus())
    expect(within(screen.getByRole("group", { name: "Next step" })).getByRole("form", { name: "Enter the rider" })).toBeInTheDocument()
  })

  it("needs the rider's name and a Philippine mobile number, takes no plate, and moves on to Mark picked up", async () => {
    serve(adminDelivery({ status: "booked", externalRef: "MX-48213", fareAmount: 82.5 }))
    answer(adminDelivery({ status: "rider_assigned", externalRef: "MX-48213", fareAmount: 82.5, riderName: "Juan D.", riderPhone: "+639000000009" }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await userEvent.type(await screen.findByLabelText("Rider's name"), "Juan D.")
    await userEvent.type(screen.getByLabelText("Rider's mobile number"), "12345")
    await userEvent.click(screen.getByRole("button", { name: "Save rider" }))
    expect(screen.getByText("Enter a mobile number like 900 000 0000")).toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText("Rider's mobile number"))
    await userEvent.type(screen.getByLabelText("Rider's mobile number"), "900 000 0009")
    await userEvent.click(screen.getByRole("button", { name: "Save rider" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/deliveries/{id}/actions", { params: { path: { id: DELIVERY_ID } }, body: { action: "assign_rider", from: "booked", riderName: "Juan D.", riderPhone: "900 000 0009", vehiclePlate: "" } })
    expect(await screen.findByRole("button", { name: "Mark picked up" })).toBeInTheDocument()
    await vi.waitFor(() => expect(screen.getByRole("group", { name: "Next step" })).toHaveFocus())
    expect(within(screen.getByRole("group", { name: "Next step" })).getByRole("button", { name: "Mark picked up" })).toBeInTheDocument()
  })

  it("marks it delivered after pickup, and then has nothing left to do", async () => {
    serve(adminDelivery({ status: "picked_up", riderName: "Juan D." }))
    answer(adminDelivery({ status: "delivered", riderName: "Juan D.", deliveredAt: "2026-12-19T11:48:00.000Z" }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Mark delivered" }))
    expect(api.POST).toHaveBeenCalledWith("/api/admin/deliveries/{id}/actions", { params: { path: { id: DELIVERY_ID } }, body: { action: "deliver", from: "picked_up" } })
    expect(await screen.findByText("Delivered at 7:48 PM. The order is completed.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Mark|Save|Close as failed|Send back/ })).not.toBeInTheDocument()
  })

  it("refuses a step on a delivery that changed since the page loaded, and shows the latest", async () => {
    serve(adminDelivery({ status: "rider_assigned", riderName: "Juan D." }))
    vi.mocked(api.POST).mockResolvedValue({ data: undefined, error: { statusCode: 409, error: "Conflict", message: "This delivery changed. Reload to see the latest." }, response: { status: 409 } } as never)
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Mark picked up" }))
    expect(toast.error).toHaveBeenCalledWith("This delivery changed. Reload to see the latest.")
  })

  it("sends a booked delivery back to booking with a reason", async () => {
    serve(adminDelivery({ status: "booked", externalRef: "MX-48213" }))
    answer(adminDelivery({ status: "needs_staff", lastError: "The rider canceled" }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Send back to booking" }))
    const sheet = await screen.findByRole("dialog")
    await userEvent.click(within(sheet).getByRole("radio", { name: "The rider canceled" }))
    await userEvent.click(within(sheet).getByRole("button", { name: "Send back to booking" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/deliveries/{id}/actions", { params: { path: { id: DELIVERY_ID } }, body: { action: "take_over", from: "booked", note: "The rider canceled" } })
    expect(await screen.findByText("Sent back: The rider canceled")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save booking" })).toBeInTheDocument()
  })

  it("shows the booking with the rider's mobile to call, a full-size tap target", async () => {
    serve(adminDelivery({ status: "rider_assigned", externalRef: "MX-48213", fareAmount: 82.5, riderName: "Juan D.", riderPhone: "+639000000009" }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const call = within(await screen.findByRole("region", { name: "Booking" })).getByRole("link", { name: "+63 900 000 0009" })
    expect(call).toHaveAttribute("href", "tel:+639000000009")
    expect(call).toHaveClass("min-h-11")
  })

  it("keeps a sent-back booking as the previous one, muted, with no rider to call", async () => {
    serve(adminDelivery({ status: "needs_staff", lastError: "The rider canceled", externalRef: "MX-48213", fareAmount: 82.5, riderName: "Juan D.", riderPhone: "+639000000009" }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const card = await screen.findByRole("region", { name: "Previous booking (sent back)" })
    expect(card).toHaveClass("text-muted")
    expect(within(card).getByText("MX-48213")).toBeInTheDocument()
    expect(within(card).queryByText("Rider's mobile")).not.toBeInTheDocument()
    expect(document.querySelector('a[href^="tel:"]')).toBeNull()
    expect(screen.queryByRole("region", { name: "Booking" })).not.toBeInTheDocument()
  })

  it("still shows a sent-back booking as the previous one after the delivery is closed as failed", async () => {
    const at = (n: number) => ({ id: `ee100000-0000-4000-8000-00000000001${n}`, actorName: "Glenn Staff", createdAt: `2026-12-19T11:2${n}:00.000Z` })
    const events = [
      ...adminDelivery().events,
      { ...at(1), fromStatus: "needs_staff", toStatus: "booked", note: null },
      { ...at(2), fromStatus: "booked", toStatus: "rider_assigned", note: null },
      { ...at(3), fromStatus: "rider_assigned", toStatus: "needs_staff", note: "The rider canceled" },
      { ...at(4), fromStatus: "needs_staff", toStatus: "failed", note: "No rider found" },
      // Anything logged after the failure (a note, say) doesn't bring the old rider back.
      { ...at(5), fromStatus: "failed", toStatus: "failed", note: "Customer told" },
    ] as AdminDelivery["events"]
    serve(adminDelivery({ status: "failed", lastError: "No rider found", externalRef: "MX-48213", fareAmount: 82.5, riderName: "Juan D.", riderPhone: "+639000000009", events }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const card = await screen.findByRole("region", { name: "Previous booking (sent back)" })
    expect(card).toHaveClass("text-muted")
    expect(document.querySelector('a[href^="tel:"]')).toBeNull()
    expect(screen.queryByRole("region", { name: "Booking" })).not.toBeInTheDocument()
  })

  it("keeps the rider to call when a delivery fails after pickup", async () => {
    const events = [
      ...adminDelivery().events,
      { id: "ee100000-0000-4000-8000-000000000011", fromStatus: "picked_up", toStatus: "failed", actorName: "Glenn Staff", note: "Parcel lost", createdAt: "2026-12-19T11:30:00.000Z" },
    ] as AdminDelivery["events"]
    serve(adminDelivery({ status: "failed", lastError: "Parcel lost", externalRef: "MX-48213", fareAmount: 82.5, riderName: "Juan D.", riderPhone: "+639000000009", events }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const card = await screen.findByRole("region", { name: "Booking" })
    expect(within(card).getByRole("link", { name: "+63 900 000 0009" })).toHaveAttribute("href", "tel:+639000000009")
  })

  it("closes the delivery and the order as failed, with a reason, apart from the next step", async () => {
    serve(adminDelivery())
    answer(adminDelivery({ status: "failed", lastError: "No rider found", order: { ...adminDelivery().order, failReason: "No rider found" } }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    await userEvent.click(await screen.findByRole("button", { name: "Close as failed" }))
    const sheet = await screen.findByRole("dialog")
    await userEvent.click(within(sheet).getByRole("button", { name: "Close as failed" }))
    expect(within(sheet).getByText("Pick a reason")).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole("radio", { name: "No rider found" }))
    await userEvent.click(within(sheet).getByRole("button", { name: "Close as failed" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/deliveries/{id}/actions", { params: { path: { id: DELIVERY_ID } }, body: { action: "fail", from: "needs_staff", note: "No rider found" } })
    expect(await screen.findByText("Closed as failed: No rider found. Both sides were emailed.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Save|Close as failed/ })).not.toBeInTheDocument()
  })

  it("lists the log with who did each step", async () => {
    serve(adminDelivery({ events: [...adminDelivery().events, { id: "ee100000-0000-4000-8000-000000000003", fromStatus: "needs_staff", toStatus: "booked", actorName: "Glenn Staff", note: null, createdAt: "2026-12-19T11:12:00.000Z" }] }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const log = await screen.findByRole("region", { name: "Log" })
    expect(within(log).getByText("Booked · Glenn Staff")).toBeInTheDocument()
    expect(within(log).getByText("Waiting · Created on payment")).toBeInTheDocument()
  })

  // One rider for several booths (05 §7.4).
  const stops = [
    stop(),
    stop({ orderId: "0b100000-0000-4000-8000-000000000043", orderNumber: "ORD-0043", status: "failed", shopName: "Thrift Tita", slotLabel: "K-02", vendorName: "Tita Cruz", vendorPhone: "+639000000002", items: [{ name: "Rattan bag", quantity: 2 }] }),
    stop({ orderId: "0b100000-0000-4000-8000-000000000044", orderNumber: "ORD-0044", shopName: "Kape't Kahoy", slotLabel: "L-01", vendorName: "Ben Ramos", vendorPhone: "+639000000004", items: [{ name: "Wooden tray", quantity: 1 }] }),
  ]

  it("lists every booth the rider collects from, with the vendor to call, striking through one that failed", async () => {
    serve(adminDelivery({ stops }))
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const booths = await screen.findByRole("region", { name: "Booths to collect from" })
    const items = within(booths).getAllByRole("listitem")
    expect(items).toHaveLength(3)
    expect(within(items[0]!).getByText("K-01 (Covered court) · Lola's Ukay")).toBeInTheDocument()
    expect(within(items[0]!).getByText("Lola Reyes · 3 items")).toBeInTheDocument()
    expect(within(items[0]!).getByRole("link", { name: "Call Lola Reyes" })).toHaveAttribute("href", "tel:+639000000001")
    expect(within(items[1]!).getByText("K-02 · Thrift Tita")).toHaveClass("line-through")
    expect(within(items[1]!).getByText("Failed")).toBeInTheDocument()
    expect(within(items[1]!).queryByRole("button")).not.toBeInTheDocument()
  })

  it("closes one booth as failed with a reason, and the delivery carries on for the others", async () => {
    serve(adminDelivery({ stops }))
    vi.mocked(api.POST).mockImplementation((async () => {
      current = adminDelivery({ stops: stops.map((s) => (s.shopName === "Kape't Kahoy" ? { ...s, status: "failed" } : s)) })
      return { data: { ok: true }, response: { status: 200 } }
    }) as never)
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    const booths = await screen.findByRole("region", { name: "Booths to collect from" })
    await userEvent.click(within(booths).getByRole("button", { name: "Close Kape't Kahoy as failed" }))
    const sheet = await screen.findByRole("dialog", { name: "Close ORD-0044 as failed?" })
    await userEvent.click(within(sheet).getByRole("radio", { name: "Out of stock" }))
    await userEvent.click(within(sheet).getByRole("button", { name: "Close this booth as failed" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/orders/{id}/booths/{orderId}/fail", {
      params: { path: { id: adminDelivery().order.id, orderId: "0b100000-0000-4000-8000-000000000044" } },
      body: { reason: "Out of stock" },
    })
    expect(await within(booths).findByText("L-01 · Kape't Kahoy")).toHaveClass("line-through")
  })
})

// B8: a delivery the test courier books and moves on its own (03 §3.6, §3.8).
describe("DeliveryPage, a courier's delivery", () => {
  const courier = (overrides: Partial<AdminDelivery> = {}) => adminDelivery({ provider: "test_courier", ...overrides })
  const NEW_ID = "de100000-0000-4000-8000-000000000043"

  it("leaves a delivery in progress to the courier: no copy blocks and no staff steps", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: courier({ status: "rider_assigned", externalRef: "TEST-ORD-0042-MIOK3X2A", fareAmount: 60.22, riderName: "Test Rider", riderPhone: "+639000000009", vehiclePlate: "TEST 001" }), response: { status: 200 } } as never)
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    expect(await screen.findByText("The test courier books and moves this delivery on its own. Nothing to do unless it comes back to Needs staff.")).toBeInTheDocument()
    expect(screen.getAllByText("Test courier").length).toBeGreaterThan(0)
    expect(screen.queryByRole("region", { name: "1 Pickup" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    const booking = screen.getByRole("region", { name: "Booking" })
    expect(within(booking).getByText("Courier reference")).toBeInTheDocument()
    expect(within(booking).getByText("TEST-ORD-0042-MIOK3X2A")).toBeInTheDocument()
  })

  it("books it by hand instead when the courier hands it over, and opens the new Maxim delivery", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: courier({ lastError: "The test courier found no rider." }), response: { status: 200 } } as never)
    vi.mocked(api.POST).mockResolvedValue({ data: adminDelivery({ id: NEW_ID }), response: { status: 200 } } as never)
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    expect(await screen.findByText("The test courier found no rider.")).toBeInTheDocument()
    expect(screen.queryByText(/Sent back/)).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "1 Pickup" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Save booking" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Close as failed" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Book it by hand instead" }))

    expect(api.POST).toHaveBeenCalledWith("/api/admin/deliveries/{id}/actions", { params: { path: { id: DELIVERY_ID } }, body: { action: "rebook", from: "needs_staff" } })
    expect(replace).toHaveBeenCalledWith(`/admin/deliveries/${NEW_ID}`)
  })

  it("offers only Close as failed once the rider has the order", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: courier({ lastError: "The rider stopped answering", pickedUpAt: "2026-12-19T11:20:00.000Z", riderName: "Test Rider" }), response: { status: 200 } } as never)
    renderWithQuery(<DeliveryPage id={DELIVERY_ID} />)

    expect(await screen.findByText("The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Book it by hand instead" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Close as failed" })).toBeInTheDocument()
  })

})
