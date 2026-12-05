import type { PublicMarketResponse, PublicOrganizerPage, PublicVendorPage } from "@creavent/shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { popupEventFixture, publicEventFixture } from "@/components/public/fixtures"
import { getMarket, getOrganizerPage, getPublicEvent, getVendorPage } from "@/lib/public-api"
import { generateMetadata as eventMetadata } from "./events/[slug]/page"
import { generateMetadata as boothMetadata } from "./events/[slug]/shop/[vendorSlug]/page"
import { generateMetadata as shopMetadata } from "./events/[slug]/shop/page"
import { generateMetadata as organizerMetadata } from "./organizers/[slug]/page"
import { generateMetadata as homeMetadata } from "./page"
import { DEFAULT_OG_IMAGE } from "@/lib/seo"
import { metadata as approvedMetadata } from "./approved/page"
import { metadata as forOrganizersMetadata } from "./for-organizers/page"
import { metadata as forVendorsMetadata } from "./for-vendors/page"
import { metadata as privacyMetadata } from "./privacy/page"
import { metadata as supportMetadata } from "./support/page"
import { metadata as termsMetadata } from "./terms/page"
import { generateMetadata as vendorMetadata } from "./vendors/[slug]/page"

vi.mock("@/lib/public-api", () => ({
  getPublicEvent: vi.fn(),
  getMarket: vi.fn(),
  getOrganizerPage: vi.fn(),
  getVendorPage: vi.fn(),
  getPublicConfig: vi.fn(),
  getListing: vi.fn(),
}))

const props = <T extends object>(params: T) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) }) as never
const publicEvent = (event = publicEventFixture()) => ({ tags: [], page: { view: "public" as const, event } })

beforeEach(() => vi.clearAllMocks())

// docs/seo-plan.md, PR 1: titles, descriptions, canonical addresses, and noindex.
describe("event page metadata", () => {
  it("titles the event with its type and city, and points to its own address", async () => {
    vi.mocked(getPublicEvent).mockResolvedValue(publicEvent(publicEventFixture({ coverUrl: "https://files.example/cover.webp" })))

    const m = await eventMetadata(props({ slug: "matina-night-flea" }))

    expect(m.title).toBe("Matina Night Flea, Flea market in Davao City · Creavent")
    expect(m.description).toBe("Davao's after-work flea market is back.")
    expect(m.alternates?.canonical).toBe("/events/matina-night-flea")
    expect(m.robots).toBeUndefined()
    expect(m.openGraph).toMatchObject({ title: "Matina Night Flea, Flea market in Davao City", images: [{ url: "https://files.example/cover.webp" }] })
  })

  it("builds a description when the organizer left it blank, and shares the default image with no cover", async () => {
    vi.mocked(getPublicEvent).mockResolvedValue(publicEvent(popupEventFixture({ description: null })))

    const m = await eventMetadata(props({ slug: "lolas-ukay-at-pandan-lane-cafe" }))

    expect(m.title).toBe("Lola's Ukay at Pandan Lane Café, Pop-up in Davao City · Creavent")
    expect(m.description).toBe("Pop-up at Pandan Lane Café, Davao City. Sat, Nov 21 · 2 PM to 8 PM. Hosted by Lola's Ukay.")
    expect(m.openGraph).toMatchObject({ images: [{ url: "/opengraph-image", width: 1200, height: 630 }] })
  })

  it("says a canceled event was canceled, and keeps a past event indexed", async () => {
    vi.mocked(getPublicEvent).mockResolvedValue(publicEvent(publicEventFixture({ status: "canceled", canceled: { at: "2026-11-12T02:00:00Z", reason: null } })))
    expect((await eventMetadata(props({ slug: "x" }))).description).toBe("Canceled. Davao's after-work flea market is back.")

    vi.mocked(getPublicEvent).mockResolvedValue(publicEvent(publicEventFixture({ status: "completed" })))
    const past = await eventMetadata(props({ slug: "x" }))
    expect(past.robots).toBeUndefined()
    expect(past.alternates?.canonical).toBe("/events/matina-night-flea")
  })

  it("keeps an event that isn't public out of search", async () => {
    vi.mocked(getPublicEvent).mockResolvedValue({ tags: [], page: { view: "not_public" } })

    expect((await eventMetadata(props({ slug: "x" }))).robots).toEqual({ index: false })
  })
})

describe("shop and booth metadata", () => {
  it("keeps the market's shop out of search", async () => {
    vi.mocked(getPublicEvent).mockResolvedValue(publicEvent())

    const m = await shopMetadata(props({ slug: "matina-night-flea" }))

    expect(m.title).toBe("Shop Matina Night Flea · Creavent")
    expect(m.robots).toEqual({ index: false })
  })

  it("keeps a booth out of search", async () => {
    const market = { market: { name: "Matina Night Flea", vendors: [{ slug: "lolas-ukay", shopName: "Lola's Ukay", slotLabel: "A-03", avatarUrl: null, products: [] }] } }
    vi.mocked(getMarket).mockResolvedValue(market as unknown as PublicMarketResponse)

    const m = await boothMetadata(props({ slug: "matina-night-flea", vendorSlug: "lolas-ukay" }))

    expect(m.title).toBe("Lola's Ukay at Matina Night Flea · Creavent")
    expect(m.robots).toEqual({ index: false })
  })
})

describe("organizer and vendor page metadata", () => {
  it("points an organizer page to its own address", async () => {
    vi.mocked(getOrganizerPage).mockResolvedValue({ organizer: { displayName: "Sari-Sari Collective", slug: "sari-sari-collective", about: null, logoUrl: null } } as unknown as PublicOrganizerPage)

    const m = await organizerMetadata(props({ slug: "sari-sari-collective" }))

    expect(m.alternates?.canonical).toBe("/organizers/sari-sari-collective")
    expect(m.openGraph).toMatchObject({ images: [{ url: "/opengraph-image" }] })
  })

  it("points a vendor page to its own address, with a description that names no city", async () => {
    const vendor = { shopName: "Lola's Ukay", slug: "lolas-ukay", description: null, categories: [], photos: [], avatarUrl: null }
    vi.mocked(getVendorPage).mockResolvedValue({ vendor } as unknown as PublicVendorPage)

    const m = await vendorMetadata(props({ slug: "lolas-ukay" }))

    expect(m.alternates?.canonical).toBe("/vendors/lolas-ukay")
    expect(m.description).toBe("Lola's Ukay sells at markets on Creavent.")
    expect(m.openGraph).toMatchObject({ images: [{ url: "/opengraph-image" }] })
  })
})

describe("listing and static page metadata", () => {
  const home = (searchParams: Record<string, string>) => homeMetadata({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) } as never)

  it("points a filtered listing address that matches a landing page to that page", async () => {
    expect((await home({ type: "flea-market" })).alternates?.canonical).toBe("/flea-markets")
    expect((await home({ type: "bazaar" })).alternates?.canonical).toBe("/bazaars")
    expect((await home({ type: "pop-up" })).alternates?.canonical).toBe("/pop-ups")
    expect((await home({ when: "weekend" })).alternates?.canonical).toBe("/this-weekend")
  })

  it("points every other listing address to the plain listing", async () => {
    expect((await home({})).alternates?.canonical).toBe("/")
    expect((await home({ type: "bazaar", city: "Davao City" })).alternates?.canonical).toBe("/")
    expect((await home({ when: "weekend", view: "calendar" })).alternates?.canonical).toBe("/")
  })

  // Place-neutral (docs/seo-plan.md, PR 3): Creavent is not for Davao only.
  it("titles the home page without a city", async () => {
    const m = await home({ type: "flea-market" })

    expect(m.title).toBe("Creavent · Markets, bazaars and pop-ups")
    expect(m.description).toBe("Find flea markets, bazaars and pop-ups, and who's selling. Vendor and exhibitor management for organizers.")
    expect(m.openGraph).toMatchObject({ title: "Markets, bazaars and pop-ups" })
  })

  it("gives each static page its own address", () => {
    expect(approvedMetadata.alternates?.canonical).toBe("/approved")
    expect(termsMetadata.alternates?.canonical).toBe("/terms")
    expect(privacyMetadata.alternates?.canonical).toBe("/privacy")
    expect(supportMetadata.alternates?.canonical).toBe("/support")
  })
})

// docs/seo-plan.md, PR 3: place-neutral titles and descriptions.
describe("vendor and organizer page metadata", () => {
  it("describes /for-vendors at its own address", () => {
    expect(forVendorsMetadata).toEqual({
      title: "Find markets to sell at · Creavent for vendors",
      description: "See flea markets, bazaars and pop-ups looking for vendors, apply with one shop profile, and pay for your slot. Free for founding users.",
      alternates: { canonical: "/for-vendors" },
      openGraph: {
        title: "Find markets to sell at",
        description: "See flea markets, bazaars and pop-ups looking for vendors, apply with one shop profile, and pay for your slot. Free for founding users.",
        siteName: "Creavent",
        type: "website",
        images: [DEFAULT_OG_IMAGE],
      },
    })
  })

  it("describes /for-organizers at its own address", () => {
    expect(forOrganizersMetadata).toEqual({
      title: "Run your market from your phone · Creavent for organizers",
      description: "Take vendor applications, review documents, assign slots and track payments for your flea market, bazaar or pop-up. Then share one link.",
      alternates: { canonical: "/for-organizers" },
      openGraph: {
        title: "Run your market from your phone",
        description: "Take vendor applications, review documents, assign slots and track payments for your flea market, bazaar or pop-up. Then share one link.",
        siteName: "Creavent",
        type: "website",
        images: [DEFAULT_OG_IMAGE],
      },
    })
  })
})
