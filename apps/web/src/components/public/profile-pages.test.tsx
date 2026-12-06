import type { PublicOrganizerPage, PublicVendorPage } from "@creavent/shared"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { card } from "../listing/fixtures"
import { OrganizerPageView } from "./organizer-page"
import { VendorPageView } from "./vendor-page"

const SUPPORT = "support@creavent.example"

const organizerPage = (overrides: Partial<PublicOrganizerPage> = {}): PublicOrganizerPage => ({
  tags: [],
  organizer: {
    id: "6e0c7b2a-3f4d-4c8e-9a1b-2c3d4e5f6a7b",
    displayName: "Sari-Sari Collective",
    slug: "sari-sari-collective",
    logoUrl: null,
    approved: true,
    about: "Night markets around Matina since 2022.",
    city: "Davao City",
    socialLinks: ["https://facebook.example.test/sari-sari-collective", "javascript:alert(1)"],
    joinedAt: "2025-03-04T00:00:00Z",
    eventsHeld: 9,
  },
  upcoming: [card("Matina Night Flea", "2026-11-14")],
  past: [
    {
      slug: "matina-october",
      name: "Matina Night Flea, October",
      typeName: "Flea market",
      startDate: "2026-10-17",
      endDate: "2026-10-17",
      opensAt: "17:00",
      closesAt: "23:00",
      venueName: "Sampaguita Event Grounds",
    },
  ],
  ...overrides,
})

// Feature 4.4 (spec §7.1, mockup OrganizerP4).
describe("OrganizerPageView", () => {
  it("shows the profile, the seal, and the counts", () => {
    render(<OrganizerPageView page={organizerPage()} supportEmail={SUPPORT} />)

    expect(screen.getByRole("heading", { level: 1, name: "Sari-Sari Collective" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Approved by Creavent/ })).toHaveAttribute("href", "/approved")
    expect(screen.getByText("Night markets around Matina since 2022.")).toBeInTheDocument()
    expect(screen.getByText("On Creavent since March 2025")).toBeInTheDocument()
    expect(screen.getByText("9")).toBeInTheDocument()
  })

  it("links only to safe social links", () => {
    render(<OrganizerPageView page={organizerPage()} supportEmail={SUPPORT} />)

    expect(screen.getByRole("link", { name: /facebook\.example\.test\/sari-sari-collective/ })).toHaveAttribute("href", "https://facebook.example.test/sari-sari-collective")
    expect(screen.queryByRole("link", { name: /alert/ })).not.toBeInTheDocument()
  })

  it("lists upcoming and past events, each linking to its page", () => {
    render(<OrganizerPageView page={organizerPage()} supportEmail={SUPPORT} />)

    expect(within(screen.getByRole("region", { name: "Upcoming" })).getByRole("link", { name: /Matina Night Flea/ })).toHaveAttribute(
      "href",
      "/events/matina-night-flea",
    )
    expect(within(screen.getByRole("region", { name: "Past events" })).getByRole("link", { name: /October/ })).toHaveAttribute("href", "/events/matina-october")
  })

  it("says when there's nothing coming up, and leaves out an empty past", () => {
    render(<OrganizerPageView page={organizerPage({ upcoming: [], past: [] })} supportEmail={SUPPORT} />)

    expect(screen.getByText("No upcoming events announced yet.")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Past events" })).not.toBeInTheDocument()
  })

  it("shows no seal while the organizer isn't approved", () => {
    render(
      <OrganizerPageView
        page={organizerPage({
          organizer: { ...organizerPage().organizer, approved: false },
        })}
        supportEmail={SUPPORT}
      />,
    )

    expect(screen.queryByText(/Approved by Creavent/)).not.toBeInTheDocument()
  })
})

const vendorPage = (overrides: Partial<PublicVendorPage> = {}): PublicVendorPage => ({
  tags: [],
  vendor: {
    id: "7e0c7b2a-3f4d-4c8e-9a1b-2c3d4e5f6a7b",
    shopName: "Lola's Ukay",
    slug: "lolas-ukay",
    avatarUrl: null,
    categories: ["Preloved clothing", "Vintage"],
    description: "Hand-picked preloved tops and denim.",
    products: "Tops, denim, jackets, bags",
    city: "Davao City",
    socialLinks: ["https://instagram.example.test/lolas-ukay"],
    photos: ["https://files.example/1.webp", "https://files.example/2.webp"],
    joinedAt: "2026-03-01T00:00:00Z",
    eventsSoldAt: 2,
  },
  next: { event: card("Matina Night Flea", "2026-11-14"), slotLabel: "A-03" },
  sold: [
    {
      slug: "matina-night-flea",
      name: "Matina Night Flea",
      typeName: "Flea market",
      startDate: "2026-11-14",
      endDate: "2026-11-14",
      opensAt: "17:00",
      closesAt: "23:00",
      venueName: "Sampaguita Event Grounds",
      organizerName: "Sari-Sari Collective",
      slotLabel: "A-03",
      isPopup: false,
      upcoming: true,
    },
    {
      slug: "matina-october",
      name: "Matina Night Flea, October",
      typeName: "Flea market",
      startDate: "2026-10-17",
      endDate: "2026-10-17",
      opensAt: "17:00",
      closesAt: "23:00",
      venueName: "Sampaguita Event Grounds",
      organizerName: "Sari-Sari Collective",
      slotLabel: "A-03",
      isPopup: false,
      upcoming: false,
    },
  ],
  upcoming: [],
  catalog: [],
  ...overrides,
})

// Feature 4.5 (spec §7.2, mockup VendorP4).
describe("VendorPageView with pop-ups", () => {
  const popupRow = {
    slug: "lolas-ukay-at-pandan-lane-cafe",
    name: "Lola's Ukay at Pandan Lane Café",
    typeName: "Pop-up",
    startDate: "2026-11-21",
    endDate: "2026-11-21",
    opensAt: "14:00",
    closesAt: "20:00",
    venueName: "Pandan Lane Café",
    organizerName: "Lola's Ukay",
    slotLabel: null,
    isPopup: true,
    upcoming: true,
  }

  it("shows their next pop-up in Find them next at, marked Pop-up instead of a slot", () => {
    render(
      <VendorPageView
        page={vendorPage({ next: { event: card("Lola's Ukay at Pandan Lane Café", "2026-11-21", "2026-11-21", { typeName: "Pop-up", isPopup: true }), slotLabel: null } })}
        supportEmail={SUPPORT}
      />,
    )

    const next = screen.getByRole("region", { name: "Find them next at" })
    expect(within(next).getByText("Their own")).toBeInTheDocument()
    expect(within(next).getByText("Pop-up")).toBeInTheDocument()
    expect(within(next).getByRole("link", { name: "See pop-up" })).toHaveAttribute("href", "/events/lola-s-ukay-at-pandan-lane-caf-")
  })

  it("lists their pop-ups in Where they've sold, marked as theirs", () => {
    render(<VendorPageView page={vendorPage({ sold: [popupRow, ...vendorPage().sold] })} supportEmail={SUPPORT} />)

    const sold = screen.getByRole("region", { name: "Where they've sold" })
    expect(within(sold).getByText("Events with a confirmed slot, and their own pop-ups")).toBeInTheDocument()
    const row = within(sold).getByRole("link", { name: /Lola's Ukay at Pandan Lane Café/ })
    expect(within(row).getByText("Their pop-up")).toBeInTheDocument()
    expect(within(row).getByText("Pop-up")).toBeInTheDocument()
  })
})

describe("VendorPageView", () => {
  it("shows the shop, its categories, products, and photos", () => {
    render(<VendorPageView page={vendorPage()} supportEmail={SUPPORT} />)

    expect(screen.getByRole("heading", { level: 1, name: "Lola's Ukay" })).toBeInTheDocument()
    expect(screen.getByText("Preloved clothing")).toBeInTheDocument()
    expect(screen.getByText("Tops, denim, jackets, bags")).toBeInTheDocument()
    expect(screen.getByText(/Since March 2026/)).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "A look at the shop" })).getAllByRole("img")).toHaveLength(2)
  })

  it("shows where to find them next, with the slot", () => {
    render(<VendorPageView page={vendorPage()} supportEmail={SUPPORT} />)

    const next = screen.getByRole("region", { name: "Find them next at" })
    expect(within(next).getByText("Matina Night Flea")).toBeInTheDocument()
    expect(within(next).getByText("A-03")).toBeInTheDocument()
    expect(within(next).getByRole("link", { name: "See event and floor plan" })).toHaveAttribute("href", "/events/matina-night-flea")
  })

  it("lists where they've sold, marking upcoming ones", () => {
    render(<VendorPageView page={vendorPage()} supportEmail={SUPPORT} />)

    const sold = screen.getByRole("region", { name: "Where they've sold" })
    expect(within(sold).getAllByRole("link")).toHaveLength(2)
    expect(within(sold).getByText("Upcoming")).toBeInTheDocument()
  })

  it("shows the profile only for a vendor with no events yet (flow 10)", () => {
    render(
      <VendorPageView
        page={vendorPage({
          next: null,
          sold: [],
          vendor: { ...vendorPage().vendor, eventsSoldAt: 0, photos: [] },
        })}
        supportEmail={SUPPORT}
      />,
    )

    expect(screen.queryByRole("region", { name: "Find them next at" })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Where they've sold" })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "A look at the shop" })).not.toBeInTheDocument()
  })
})

// B2's milestone: the products show on the vendor's public page
// (docs/event-shop/04-build-plan-and-designs.md §2).
describe("VendorPageView products", () => {
  const item = (name: string, overrides: Partial<PublicVendorPage["catalog"][number]> = {}) => ({
    id: `e1000000-0000-4000-8000-${name.length.toString().padStart(12, "0")}`,
    name,
    description: null,
    price: 450,
    currency: "PHP",
    categoryName: "Preloved clothing",
    photoUrls: [],
    soldOutUntil: null,
    ...overrides,
  })

  it("lists their products in order, with the cover photo, name, price and category", () => {
    const catalog = [item("Denim jacket", { photoUrls: ["https://files.test/jacket.webp", "https://files.test/2.webp"] }), item("Vintage tote bag", { price: 1250 })]
    render(<VendorPageView page={vendorPage({ catalog })} supportEmail={SUPPORT} />)

    const products = screen.getByRole("region", { name: "Products" })
    const tiles = within(products).getAllByRole("listitem")
    expect(tiles.map((t) => within(t).getByRole("heading").textContent)).toEqual(["Denim jacket", "Vintage tote bag"])
    expect(within(tiles[0]!).getByRole("img", { name: "Denim jacket" })).toHaveAttribute("src", "https://files.test/jacket.webp")
    expect(within(tiles[1]!).getByText("₱1,250")).toBeInTheDocument()
    expect(within(tiles[1]!).getByText("Preloved clothing")).toBeInTheDocument()
    expect(within(products).getByText("2 products")).toBeInTheDocument()
  })

  it("marks a product sold out today until that time passes", async () => {
    const catalog = [item("Denim jacket", { soldOutUntil: new Date(Date.now() + 3_600_000).toISOString() }), item("Vintage tote", { soldOutUntil: new Date(Date.now() - 1000).toISOString() })]
    render(<VendorPageView page={vendorPage({ catalog })} supportEmail={SUPPORT} />)

    const [jacket, tote] = within(screen.getByRole("region", { name: "Products" })).getAllByRole("listitem")
    expect(await within(jacket!).findByText("Sold out today")).toBeInTheDocument()
    expect(within(tote!).queryByText("Sold out today")).not.toBeInTheDocument()
  })

  it("shows the first 8, then the rest on request", async () => {
    const catalog = Array.from({ length: 12 }, (_, i) => ({ ...item(`Item ${i + 1}`), id: `e1000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}` }))
    render(<VendorPageView page={vendorPage({ catalog })} supportEmail={SUPPORT} />)

    const products = screen.getByRole("region", { name: "Products" })
    expect(within(products).getAllByRole("listitem")).toHaveLength(8)
    await userEvent.click(within(products).getByRole("button", { name: "See all 12 products" }))
    expect(within(products).getAllByRole("listitem")).toHaveLength(12)
  })

  it("has no Products section before they list any", () => {
    render(<VendorPageView page={vendorPage()} supportEmail={SUPPORT} />)

    expect(screen.queryByRole("region", { name: "Products" })).not.toBeInTheDocument()
  })
})

// For the beta the photos show the whole shop, first under the shop details (docs/beta-hidden-features.md).
describe("VendorPageView, A look at the shop", () => {
  it("comes right after the shop details, before the products and where they've sold", () => {
    const catalog = [{ id: "e1000000-0000-4000-8000-000000000001", name: "Denim jacket", description: null, price: 450, currency: "PHP", categoryName: "Preloved clothing", photoUrls: [], soldOutUntil: null }]
    render(<VendorPageView page={vendorPage({ catalog })} supportEmail={SUPPORT} />)

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    const look = headings.indexOf("A look at the shop")
    expect(headings.slice(0, look)).toEqual(["Find them next at"])
    expect(look).toBeLessThan(headings.indexOf("Products"))
    expect(look).toBeLessThan(headings.indexOf("Where they've sold"))
  })
})
