import { screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery, signedInMe } from "@/test-utils"
import { EditAddressPage, NewAddressPage } from "./address-pages"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn() } }))

const office = {
  id: "a0000000-0000-4000-8000-000000000002",
  label: "Office",
  recipientName: "Rina Villanueva",
  phone: "+639000000002",
  addressLine: "3F Example Bldg",
  landmark: "Across the bakery",
  barangay: "Barangay 4-A",
  barangayPsgcCode: "1130700137",
  city: "Davao City",
  latitude: 7.07,
  longitude: 125.61,
  plusCode: "6QV73JC6+22",
  pinSource: "search",
  gpsAccuracyM: null,
  pinConfirmedAt: "2026-11-29T05:00:00.000Z",
  googlePlaceId: null,
  notes: null,
  isDefault: false,
}

beforeEach(() => {
  vi.mocked(api.GET).mockImplementation((async (path: string) => ({
    data: path === "/api/me" ? signedInMe : { addresses: [office] },
    response: { status: 200 },
  })) as never)
  vi.mocked(api.POST).mockResolvedValue({ data: { barangay: "Barangay 4-A", barangayPsgcCode: "1130700137", city: "Davao City", plusCode: "6QV73JC6+22" }, response: { status: 200 } } as never)
})

describe("address pages", () => {
  it("adds an address, with a way back to the account", async () => {
    renderWithQuery(<NewAddressPage />)

    expect(await screen.findByRole("heading", { level: 1, name: "Add an address" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account#addresses")
  })

  it("edits one of the user's addresses", async () => {
    renderWithQuery(<EditAddressPage id={office.id} />)

    expect(await screen.findByRole("heading", { level: 1, name: "Edit Office" })).toBeInTheDocument()
    expect(screen.getByLabelText(/House, street and building/)).toHaveValue("3F Example Bldg")
  })

  it("says so when the address isn't the user's or is gone", async () => {
    renderWithQuery(<EditAddressPage id="a0000000-0000-4000-8000-000000000099" />)

    expect(await screen.findByText("This address isn't in your account. It may have been deleted.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to your addresses" })).toHaveAttribute("href", "/account#addresses")
  })
})
