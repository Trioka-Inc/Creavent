import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { setupFixture } from "./fixtures"
import { OrderingPanel } from "./ordering-panel"

vi.mock("@/lib/api", () => ({ api: { PUT: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

beforeEach(() => vi.clearAllMocks())

// "Let shoppers order at this event" (docs/event-shop/00-overview.md §4, 02 §6.3 item 24a).
describe("OrderingPanel", () => {
  it("is on by default and saves at once when turned off", async () => {
    const off = setupFixture({ ordering: { enabled: false } })
    vi.mocked(api.PUT).mockResolvedValue({ data: off, response: { status: 200 } } as never)
    const onSaved = vi.fn()
    renderWithQuery(<OrderingPanel setup={setupFixture()} onSaved={onSaved} />)

    const toggle = screen.getByRole("switch", { name: "Let shoppers order at this event" })
    expect(toggle).toBeChecked()
    await userEvent.click(toggle)

    expect(api.PUT).toHaveBeenCalledWith("/api/organizer/events/{id}/ordering", { params: { path: { id: off.id } }, body: { enabled: false } })
    expect(onSaved).toHaveBeenCalledWith(off)
    expect(toast.success).toHaveBeenCalledWith("New orders stop. Orders already placed carry on.")
  })

  it("says ordering also needs the venue's map pin when there is none", () => {
    renderWithQuery(<OrderingPanel setup={setupFixture()} onSaved={vi.fn()} />)
    expect(screen.getByText("Ordering also needs the venue's map pin.")).toBeInTheDocument()
  })
})
