import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery, signedInMe } from "@/test-utils"
import { AddressForm } from "./address-form"

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))
// The map needs WebGL: a tap stands in for it (its own test covers it).
vi.mock("./maplibre-map", () => ({
  MapLibreMap: ({ onMove }: { onMove: (p: object, deliberate: boolean) => void }) => (
    <button type="button" onClick={() => onMove({ latitude: 7.06, longitude: 125.59 }, false)}>
      Tap the map
    </button>
  ),
}))

const push = vi.fn()
const me = { ...signedInMe, fullName: "Rina Villanueva", phone: "+639000000002" }
const matina = { barangay: "Matina Crossing", barangayPsgcCode: "1130700075", city: "Davao City", plusCode: "6QV73H6R+22" }
const saved = {
  id: "5b1f7c1e-8a3d-4c2b-9e4f-0a1b2c3d4e5f",
  label: "Home",
  recipientName: "Rina Villanueva",
  phone: "+639000000002",
  addressLine: "12 Example St",
  landmark: "Beside the green gate",
  ...matina,
  latitude: 7.06,
  longitude: 125.59,
  pinSource: "drag" as const,
  gpsAccuracyM: null,
  pinConfirmedAt: "2026-11-29T05:00:00.000Z",
  googlePlaceId: null,
  notes: null,
  isDefault: true,
}

function answer(write: { data?: object; error?: object; status: number } = { data: saved, status: 201 }) {
  vi.mocked(api.POST).mockImplementation((async (path: string) =>
    path === "/api/me/addresses/locate"
      ? { data: matina, response: { status: 200 } }
      : { data: write.data, error: write.error, response: { status: write.status } }) as never)
  vi.mocked(api.PUT).mockResolvedValue({ data: saved, response: { status: 200 } } as never)
  vi.mocked(api.DELETE).mockResolvedValue({ data: undefined, response: { status: 204 } } as never)
}

async function confirmPin() {
  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: "Tap the map" }))
  await user.click(await screen.findByRole("button", { name: "This is my door" }))
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ push } as never)
  answer()
})

describe("AddressForm, new", () => {
  it("fills in the account's name and mobile number, and saves only with a confirmed pin", async () => {
    renderWithQuery(<AddressForm me={me} />)

    expect(screen.getByLabelText(/Recipient name/)).toHaveValue("Rina Villanueva")
    expect(screen.getByLabelText(/Mobile number/)).toHaveValue("9000000002")
    expect(screen.getByRole("button", { name: "Save address" })).toBeDisabled()

    await confirmPin()

    expect(screen.getByRole("button", { name: "Save address" })).toBeEnabled()
  })

  it("saves the address with its pin and goes back to the account", async () => {
    renderWithQuery(<AddressForm me={me} />)
    const user = await confirmPin()

    await user.type(screen.getByLabelText(/Label/), "Home")
    await user.type(screen.getByLabelText(/House, street and building/), "12 Example St")
    await user.type(screen.getByLabelText(/Landmark/), "Beside the green gate")
    await user.type(screen.getByLabelText(/Notes for the rider/), "Call at the gate")
    await user.click(screen.getByRole("button", { name: "Save address" }))

    expect(api.POST).toHaveBeenLastCalledWith("/api/me/addresses", {
      body: {
        label: "Home",
        recipientName: "Rina Villanueva",
        phone: "+639000000002",
        addressLine: "12 Example St",
        landmark: "Beside the green gate",
        notes: "Call at the gate",
        latitude: 7.06,
        longitude: 125.59,
        pinSource: "drag",
        gpsAccuracyM: null,
        googlePlaceId: null,
        pinConfirmed: true,
      },
    })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/account#addresses"))
    expect(toast.success).toHaveBeenCalledWith("Address saved")
  })

  // From the checkout's "Add an address", saving goes back to the checkout (02 P5).
  it("goes back to the page in ?next= after saving", async () => {
    window.history.replaceState(null, "", "/account/addresses/new?next=%2Fevents%2Fx%2Fshop%2Fy%2Fcheckout%3Fitems%3Da.1")
    renderWithQuery(<AddressForm me={me} />)
    const user = await confirmPin()
    await user.type(screen.getByLabelText(/House, street and building/), "12 Example St")
    await user.type(screen.getByLabelText(/Landmark/), "Beside the green gate")
    await user.click(screen.getByRole("button", { name: "Save address" }))

    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/events/x/shop/y/checkout?items=a.1"))
    window.history.replaceState(null, "", "/")
  })

  // Next keeps a visited page's state for the next visit, so a saved form
  // must not come back filled in (found by the B3a end-to-end test).
  it("starts empty again after saving, for the next address", async () => {
    renderWithQuery(<AddressForm me={me} />)
    const user = await confirmPin()
    await user.type(screen.getByLabelText(/House, street and building/), "12 Example St")
    await user.type(screen.getByLabelText(/Landmark/), "Beside the green gate")

    await user.click(screen.getByRole("button", { name: "Save address" }))

    await vi.waitFor(() => expect(push).toHaveBeenCalled())
    expect(screen.getByLabelText(/House, street and building/)).toHaveValue("")
    expect(screen.queryByText("Pin confirmed")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save address" })).toBeDisabled()
  })

  it("shows what is missing next to each field", async () => {
    renderWithQuery(<AddressForm me={{ ...me, phone: null }} />)
    const user = await confirmPin()

    await user.click(screen.getByRole("button", { name: "Save address" }))

    expect(await screen.findByText("Enter the house, street and building")).toBeInTheDocument()
    expect(screen.getByText("Enter something the rider can look for")).toBeInTheDocument()
    expect(screen.getByText("Enter a mobile number like 900 000 0000")).toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalledWith("/api/me/addresses", expect.anything())
  })

  it("shows why the API refused it", async () => {
    answer({ error: { message: "You can keep up to 10 addresses. Delete one first." }, status: 409 })
    renderWithQuery(<AddressForm me={me} />)
    const user = await confirmPin()
    await user.type(screen.getByLabelText(/House, street and building/), "12 Example St")
    await user.type(screen.getByLabelText(/Landmark/), "Beside the green gate")

    await user.click(screen.getByRole("button", { name: "Save address" }))

    expect(await screen.findByText("You can keep up to 10 addresses. Delete one first.")).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })
})

describe("AddressForm, edit", () => {
  it("starts from the saved address with its pin confirmed, and saves the changes", async () => {
    renderWithQuery(<AddressForm me={me} address={saved} />)

    expect(screen.getByLabelText(/House, street and building/)).toHaveValue("12 Example St")
    expect(screen.getByText("Pin confirmed")).toBeInTheDocument()
    expect(await screen.findByText("Barangay Matina Crossing, Davao City")).toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: "Save address" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/me/addresses/{id}", {
      params: { path: { id: saved.id } },
      body: expect.objectContaining({ addressLine: "12 Example St", latitude: 7.06, pinSource: "drag", pinConfirmed: true }),
    })
  })

  it("deletes the address after a confirm", async () => {
    renderWithQuery(<AddressForm me={me} address={saved} />)

    await userEvent.click(screen.getByRole("button", { name: "Delete address" }))
    const dialog = await screen.findByRole("dialog", { name: "Delete this address?" })
    expect(within(dialog).getByText("Orders you placed keep their own copy of it.")).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete address" }))

    expect(api.DELETE).toHaveBeenCalledWith("/api/me/addresses/{id}", { params: { path: { id: saved.id } } })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/account#addresses"))
    expect(toast.success).toHaveBeenCalledWith("Address deleted")
  })
})
