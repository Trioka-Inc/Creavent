import type { OnboardingState } from "@creavent/shared"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { OrganizerProfileEdit } from "./organizer-profile-edit"
import { VendorProfileEdit } from "./vendor-profile-edit"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), PUT: vi.fn(), POST: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

const cat = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`
const photo = (n: number) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-2222-4222-8222-222222222222`, url: `https://files.test/p${n}.webp` })

const state: OnboardingState = {
  categories: [
    { id: cat(1), name: "Preloved clothing" },
    { id: cat(2), name: "Vintage" },
  ],
  phone: "+639000001093",
  avatar: null,
  vendor: {
    shopName: "Lola's Ukay",
    slug: "lolas-ukay",
    categoryIds: [cat(1)],
    description: "Preloved tops.",
    products: "Tops",
    photos: [photo(1), photo(2)],
    socialLinks: ["https://facebook.example.test/lolas-ukay"],
    hostApprovalStatus: "not_submitted",
    hostReviewedLinks: [],
  },
  organizer: {
    displayName: "Bazaar ng Mintal",
    slug: "mintal",
    logo: null,
    city: "Davao City",
    about: "Monthly.",
    socialLinks: ["https://facebook.example.test/bazaar-ng-mintal", "https://instagram.example.test/new-page"],
    contactEmail: "b@example.com",
    approvalStatus: "approved",
    approvalSubmittedAt: "2026-11-01T00:00:00.000Z",
    reviewedAt: "2026-11-02T00:00:00.000Z",
    rejectionReason: null,
    reviewedLinks: ["https://facebook.example.test/bazaar-ng-mintal"],
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.GET).mockImplementation((async (path: string) => ({
    data: path === "/api/profile/slug-available" ? { available: true } : state,
    response: { status: 200 },
  })) as never)
  vi.mocked(api.PUT).mockResolvedValue({ data: state, response: { status: 200 } } as never)
})

describe("VendorProfileEdit", () => {
  it("shows the shop profile, with Save disabled until something changes", async () => {
    renderWithQuery(<VendorProfileEdit />)

    expect(await screen.findByDisplayValue("Lola's Ukay")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Shop profile" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /View public page/ })).toHaveAttribute("href", "/vendors/lolas-ukay")
    // Phones reach Products from here: it isn't in the tab bar (docs/event-shop/02-flows-and-pages.md §3.4).
    expect(screen.getByRole("link", { name: /Products/ })).toHaveAttribute("href", "/vendor/products")
    // And Pop-ups, since Orders took its place in the tab bar (02 §3.3, 04 §5 Q7).
    expect(screen.getByRole("link", { name: /Pop-ups/ })).toHaveAttribute("href", "/vendor/popups")
    expect(screen.getByText("No unsaved changes")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled()
  })

  // Each control renders once at every width: placement comes from the layout, not hidden copies.
  it("links to Account settings once", async () => {
    renderWithQuery(<VendorProfileEdit />)

    await screen.findByDisplayValue("Lola's Ukay")
    expect(screen.getAllByRole("link", { name: /Account settings/ })).toHaveLength(1)
  })

  it("saves the whole profile, with the photo made cover moved first", async () => {
    renderWithQuery(<VendorProfileEdit />)

    const name = await screen.findByLabelText("Shop name")
    await userEvent.clear(name)
    await userEvent.type(name, "Lola's Ukay PH")
    await userEvent.click(screen.getByRole("button", { name: "Make photo 2 the cover" }))
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/profile", {
      body: expect.objectContaining({
        shopName: "Lola's Ukay PH",
        slug: "lolas-ukay",
        categoryIds: [cat(1)],
        photoFileIds: [photo(2).id, photo(1).id],
        avatarFileId: null,
        socialLinks: ["https://facebook.example.test/lolas-ukay"],
      }),
    })
  })

  it("discards changes", async () => {
    renderWithQuery(<VendorProfileEdit />)

    const name = await screen.findByLabelText("Shop name")
    await userEvent.type(name, " extra")
    await userEvent.click(screen.getByRole("button", { name: "Discard" }))

    expect(screen.getByLabelText("Shop name")).toHaveValue("Lola's Ukay")
    expect(screen.getByText("No unsaved changes")).toBeInTheDocument()
  })

  it("says when a new page link is taken", async () => {
    vi.mocked(api.GET).mockImplementation((async (path: string) => ({
      data: path === "/api/profile/slug-available" ? { available: false } : state,
      response: { status: 200 },
    })) as never)
    renderWithQuery(<VendorProfileEdit />)

    const slug = await screen.findByLabelText("Page link")
    await userEvent.clear(slug)
    await userEvent.type(slug, "taken-shop")

    expect(await screen.findByText("This link is taken. Try another.")).toBeInTheDocument()
  })

  it("removes a photo", async () => {
    renderWithQuery(<VendorProfileEdit />)

    await userEvent.click(await screen.findByRole("button", { name: "Remove photo 1" }))
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/profile", {
      body: expect.objectContaining({ photoFileIds: [photo(2).id] }),
    })
  })
})

describe("VendorProfileEdit for an approved pop-up host", () => {
  beforeEach(() => {
    const host = { ...state, vendor: { ...state.vendor!, hostApprovalStatus: "approved" as const, hostReviewedLinks: ["https://facebook.example.test/lolas-ukay"] } }
    vi.mocked(api.GET).mockResolvedValue({ data: host, response: { status: 200 } } as never)
  })

  it("warns that a new shop name sends host approval back for review", async () => {
    renderWithQuery(<VendorProfileEdit />)

    const name = await screen.findByLabelText("Shop name")
    expect(screen.queryByText("This sends your host approval back for review")).not.toBeInTheDocument()
    await userEvent.type(name, " PH")

    const warning = screen.getByText("This sends your host approval back for review").closest("[role=alert], div")!
    expect(within(warning as HTMLElement).getByText(/Your announced pop-ups stay up, but you can't edit them/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save and send for review" })).toBeInTheDocument()
  })

  it("doesn't warn when a link is removed", async () => {
    renderWithQuery(<VendorProfileEdit />)

    await userEvent.click(await screen.findByRole("button", { name: "Remove https://facebook.example.test/lolas-ukay" }))

    expect(screen.queryByText("This sends your host approval back for review")).not.toBeInTheDocument()
  })
})

describe("OrganizerProfileEdit", () => {
  it("shows the approval and marks the links Creavent reviewed", async () => {
    renderWithQuery(<OrganizerProfileEdit />)

    expect(await screen.findByDisplayValue("Bazaar ng Mintal")).toBeInTheDocument()
    expect(screen.getAllByText("Approved by Creavent")).toHaveLength(1)
    const links = screen.getByRole("list", { name: "Your links" })
    expect(within(links).getAllByText("Reviewed")).toHaveLength(1)
  })

  it("warns that a new name goes back to review, then saves", async () => {
    renderWithQuery(<OrganizerProfileEdit />)

    const name = await screen.findByLabelText("Organizer name")
    await userEvent.clear(name)
    await userEvent.type(name, "Mintal Market")

    expect(screen.getByText(/back to review/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(api.PUT).toHaveBeenCalledWith("/api/organizer/profile", {
      body: expect.objectContaining({ displayName: "Mintal Market", contactEmail: "b@example.com", slug: "mintal" }),
    })
  })

  it("keeps at least one link", async () => {
    renderWithQuery(<OrganizerProfileEdit />)

    await userEvent.click(await screen.findByRole("button", { name: "Remove https://facebook.example.test/bazaar-ng-mintal" }))
    await userEvent.click(screen.getByRole("button", { name: "Remove https://instagram.example.test/new-page" }))
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))

    expect(await screen.findByText("Keep at least one link")).toBeInTheDocument()
    expect(api.PUT).not.toHaveBeenCalled()
  })
})
