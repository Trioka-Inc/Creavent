import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { AddressesSection } from "./addresses-section"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))

function address(id: string, extra: object = {}) {
  return {
    id,
    label: "Home",
    recipientName: "Rina Villanueva",
    phone: "+639000000002",
    addressLine: "12 Example St",
    landmark: "Beside the green gate",
    barangay: "Matina Crossing",
    barangayPsgcCode: "1130700075",
    city: "Davao City",
    latitude: 7.06,
    longitude: 125.59,
    plusCode: "6QV73H6R+22",
    pinSource: "drag",
    gpsAccuracyM: null,
    pinConfirmedAt: "2026-11-29T05:00:00.000Z",
    googlePlaceId: null,
    notes: null,
    isDefault: false,
    ...extra,
  }
}

const home = address("a0000000-0000-4000-8000-000000000001", { isDefault: true })
const office = address("a0000000-0000-4000-8000-000000000002", { label: "Office", addressLine: "3F Example Bldg", barangay: "Barangay 4-A" })

function serve(addresses: object[]) {
  vi.mocked(api.GET).mockResolvedValue({ data: { addresses }, response: { status: 200 } } as never)
}

const card = (label: string) => screen.getByRole("listitem", { name: label })

beforeEach(() => {
  vi.clearAllMocks()
})

describe("AddressesSection", () => {
  it("says there are none yet, with a way to add one", async () => {
    serve([])
    renderWithQuery(<AddressesSection />)

    expect(await screen.findByText("No delivery addresses yet.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Add an address" })).toHaveAttribute("href", "/account/addresses/new")
  })

  it("lists each address with its barangay, marks the default, and links to edit", async () => {
    serve([home, office])
    renderWithQuery(<AddressesSection />)

    await screen.findByRole("listitem", { name: "Home" })
    expect(within(card("Home")).getByText("Default")).toBeInTheDocument()
    expect(within(card("Home")).getByText("Rina Villanueva")).toBeInTheDocument()
    expect(within(card("Home")).getByText("12 Example St")).toBeInTheDocument()
    expect(within(card("Home")).getByText("Barangay Matina Crossing, Davao City")).toBeInTheDocument()
    expect(within(card("Office")).getByText("Barangay 4-A, Davao City")).toBeInTheDocument()
    expect(within(card("Office")).queryByText("Default")).not.toBeInTheDocument()
    expect(within(card("Office")).getByRole("link", { name: "Edit Office" })).toHaveAttribute("href", `/account/addresses/${office.id}`)
    expect(within(card("Home")).queryByRole("button", { name: /Make default/ })).not.toBeInTheDocument()
  })

  it("names an address without a label by its street, shown once", async () => {
    serve([address(home.id, { label: null, addressLine: "Purok 5", isDefault: true })])
    renderWithQuery(<AddressesSection />)

    const item = await screen.findByRole("listitem", { name: "Purok 5" })
    expect(within(item).getAllByText(/Purok 5/)).toHaveLength(1)
    expect(within(item).getByText("Rina Villanueva")).toBeInTheDocument()
  })

  it("makes another address the default", async () => {
    serve([home, office])
    vi.mocked(api.POST).mockResolvedValue({
      data: { addresses: [{ ...office, isDefault: true }, { ...home, isDefault: false }] },
      response: { status: 200 },
    } as never)
    renderWithQuery(<AddressesSection />)

    await userEvent.click(await screen.findByRole("button", { name: "Make Office the default" }))

    expect(api.POST).toHaveBeenCalledWith("/api/me/addresses/{id}/default", { params: { path: { id: office.id } } })
    await vi.waitFor(() => expect(within(card("Office")).getByText("Default")).toBeInTheDocument())
  })

  it("stops offering to add one at the limit of 10", async () => {
    serve(Array.from({ length: 10 }, (_, i) => address(`a0000000-0000-4000-8000-0000000000${10 + i}`, { label: `Place ${i}`, isDefault: i === 0 })))
    renderWithQuery(<AddressesSection />)

    expect(await screen.findByText("You can keep up to 10 addresses. Delete one to add another.")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Add an address" })).not.toBeInTheDocument()
  })
})
