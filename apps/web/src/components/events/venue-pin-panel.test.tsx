import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { EventShopProvider } from "@/lib/event-shop"
import { renderWithQuery } from "@/test-utils"
import { EVENT_ID, setupFixture } from "./fixtures"
import { VenuePinPanel } from "./venue-pin-panel"

vi.mock("@/lib/api", () => ({ api: { POST: vi.fn(), PUT: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))
// The map needs WebGL: a tap stands in for it (its own test covers it).
vi.mock("@/components/addresses/maplibre-map", () => ({
  MapLibreMap: ({ onMove }: { onMove: (p: object, deliberate: boolean) => void }) => (
    <button type="button" onClick={() => onMove({ latitude: 7.07, longitude: 125.61 }, false)}>
      Tap the map
    </button>
  ),
}))

const pinned = { latitude: 7.07, longitude: 125.61, landmark: "Beside the covered court's main gate", barangay: "Barangay 4-A", plusCode: "6QV73JC6+22" }
const saved = setupFixture()
saved.details.venuePin = pinned

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.POST).mockResolvedValue({
    data: { barangay: "Barangay 4-A", barangayPsgcCode: "1130700137", city: "Davao City", plusCode: "6QV73JC6+22" },
    response: { status: 200 },
  } as never)
  vi.mocked(api.PUT).mockResolvedValue({ data: saved, response: { status: 200 } } as never)
})

async function placePin() {
  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: "Set the venue pin" }))
  await user.click(screen.getByRole("button", { name: "Tap the map" }))
  await user.click(await screen.findByRole("button", { name: "This is the venue" }))
  return user
}

describe("VenuePinPanel", () => {
  it("says the event has no pin yet and why it matters", () => {
    renderWithQuery(<VenuePinPanel setup={setupFixture()} onSaved={vi.fn()} />)

    expect(screen.getByRole("region", { name: "Venue map pin" })).toBeInTheDocument()
    expect(screen.getByText("No pin yet. Online ordering at this event needs it.")).toBeInTheDocument()
  })

  it("saves a confirmed pin with its landmark", async () => {
    const onSaved = vi.fn()
    renderWithQuery(<VenuePinPanel setup={setupFixture()} onSaved={onSaved} />)
    const user = await placePin()

    await user.type(screen.getByLabelText(/Landmark/), "Beside the covered court's main gate")
    await user.click(screen.getByRole("button", { name: "Save venue pin" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/organizer/events/{id}/venue-pin", {
      params: { path: { id: EVENT_ID } },
      body: { latitude: 7.07, longitude: 125.61, landmark: "Beside the covered court's main gate", pinConfirmed: true },
    })
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved))
    expect(toast.success).toHaveBeenCalledWith("Venue pin saved")
  })

  it("saves on Enter in the landmark, without sending the details form around it", async () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault())
    renderWithQuery(
      <form onSubmit={submit}>
        <VenuePinPanel setup={setupFixture()} onSaved={vi.fn()} />
      </form>
    )
    const user = await placePin()

    await user.type(screen.getByLabelText(/Landmark/), "Main gate{Enter}")

    await vi.waitFor(() => expect(api.PUT).toHaveBeenCalled())
    expect(submit).not.toHaveBeenCalled()
  })

  it("can't save until the pin is confirmed", async () => {
    renderWithQuery(<VenuePinPanel setup={setupFixture()} onSaved={vi.fn()} />)

    await userEvent.click(screen.getByRole("button", { name: "Set the venue pin" }))

    expect(screen.getByRole("button", { name: "Save venue pin" })).toBeDisabled()
    expect(screen.getByText("Save details doesn't save the pin. Use Save venue pin.")).toBeInTheDocument()
  })

  it("shows the saved pin's barangay, Plus Code and landmark, and can move it", async () => {
    renderWithQuery(<VenuePinPanel setup={saved} onSaved={vi.fn()} />)

    expect(screen.getByText("Barangay 4-A")).toBeInTheDocument()
    expect(screen.getByText("6QV73JC6+22")).toBeInTheDocument()
    expect(screen.getByText("Beside the covered court's main gate")).toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: "Move the pin" }))

    expect(screen.getByText("Pin confirmed")).toBeInTheDocument()
    expect(screen.getByLabelText(/Landmark/)).toHaveValue("Beside the covered court's main gate")
  })

  it("shows why the API refused the pin", async () => {
    vi.mocked(api.PUT).mockResolvedValue({ data: undefined, error: { message: "This event is canceled" }, response: { status: 409 } } as never)
    renderWithQuery(<VenuePinPanel setup={setupFixture()} onSaved={vi.fn()} />)
    const user = await placePin()

    await user.click(screen.getByRole("button", { name: "Save venue pin" }))

    expect(await screen.findByText("This event is canceled")).toBeInTheDocument()
  })
})

// The beta hides the event shop (docs/beta-hidden-features.md, item 13): the pin stays, for the map.
describe("VenuePinPanel while the event shop is off", () => {
  it("doesn't say online ordering needs the pin", () => {
    renderWithQuery(
      <EventShopProvider enabled={false}>
        <VenuePinPanel setup={setupFixture()} onSaved={vi.fn()} />
      </EventShopProvider>,
    )

    expect(screen.getByText("No pin yet.")).toBeInTheDocument()
    expect(screen.queryByText(/Online ordering/)).not.toBeInTheDocument()
  })
})
