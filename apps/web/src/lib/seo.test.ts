import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { popupEventFixture, publicEventFixture } from "@/components/public/fixtures"
import { BRAND_LINE, eventDescription, eventJsonLd, eventTitle, faqJsonLd, organizationJsonLd, siteJsonLd, siteUrl } from "./seo"

beforeEach(() => {
  vi.stubEnv("SITE_URL", "https://creavent.test")
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "")
})
afterEach(() => vi.unstubAllEnvs())

// docs/seo-plan.md, PR 1.
describe("siteUrl", () => {
  it("is SITE_URL without a trailing slash", () => {
    vi.stubEnv("SITE_URL", "https://creavent.test/")
    expect(siteUrl()).toBe("https://creavent.test")
  })

  it("falls back to Vercel's production address, then to the local app", () => {
    vi.stubEnv("SITE_URL", "")
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "creavent.example")
    expect(siteUrl()).toBe("https://creavent.example")

    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "")
    expect(siteUrl()).toBe("http://localhost:3100")
  })
})

describe("eventTitle", () => {
  it("carries the event's own type and city", () => {
    expect(eventTitle(publicEventFixture())).toBe("Matina Night Flea, Flea market in Davao City")
    expect(eventTitle(popupEventFixture({ city: "Tagum City" }))).toBe("Lola's Ukay at Pandan Lane Café, Pop-up in Tagum City")
  })

  it("leaves the city out when there is none", () => {
    expect(eventTitle(publicEventFixture({ city: null }))).toBe("Matina Night Flea, Flea market")
  })
})

describe("eventDescription", () => {
  it("is the organizer's description when there is one", () => {
    expect(eventDescription(publicEventFixture())).toBe("Davao's after-work flea market is back.")
  })

  it("cuts a long description at a word, under 160 characters", () => {
    const description = eventDescription(publicEventFixture({ description: "Ukay and food stalls ".repeat(20) }))
    expect(description.length).toBeLessThanOrEqual(160)
    expect(description).toMatch(/stalls Ukay and…$/)
  })

  it("is built from the type, venue, city, schedule, and vendor count when the organizer left it blank", () => {
    expect(eventDescription(publicEventFixture({ description: null }))).toBe(
      "Flea market at Sampaguita Event Grounds, Davao City. Sat, Nov 14 · 5 PM to 11 PM. 3 vendors confirmed."
    )
    expect(eventDescription(publicEventFixture({ description: "  ", vendors: [] }))).toBe("Flea market at Sampaguita Event Grounds, Davao City. Sat, Nov 14 · 5 PM to 11 PM.")
  })

  it("names a pop-up's host", () => {
    expect(eventDescription(popupEventFixture({ description: null }))).toBe("Pop-up at Pandan Lane Café, Davao City. Sat, Nov 21 · 2 PM to 8 PM. Hosted by Lola's Ukay.")
  })

  it("says first when an event was canceled", () => {
    expect(eventDescription(publicEventFixture({ status: "canceled", canceled: { at: "2026-11-12T02:00:00Z", reason: null } }))).toBe(
      "Canceled. Davao's after-work flea market is back."
    )
  })
})

describe("eventJsonLd", () => {
  it("describes a scheduled event with Manila times, its place, and its organizer", () => {
    expect(eventJsonLd(publicEventFixture({ coverUrl: "https://files.example/cover.webp", latitude: 7.06, longitude: 125.59 }))).toEqual({
      "@context": "https://schema.org",
      "@type": "Event",
      name: "Matina Night Flea",
      url: "https://creavent.test/events/matina-night-flea",
      startDate: "2026-11-14T17:00:00+08:00",
      endDate: "2026-11-14T23:00:00+08:00",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      description: "Davao's after-work flea market is back.",
      image: ["https://files.example/cover.webp"],
      location: {
        "@type": "Place",
        name: "Sampaguita Event Grounds",
        address: {
          "@type": "PostalAddress",
          streetAddress: "MacArthur Highway, Matina",
          addressLocality: "Davao City",
          addressRegion: "Davao del Sur",
          addressCountry: "PH",
        },
        geo: { "@type": "GeoCoordinates", latitude: 7.06, longitude: 125.59 },
      },
      organizer: { "@type": "Organization", name: "Sari-Sari Collective", url: "https://creavent.test/organizers/sari-sari-collective" },
    })
  })

  it("runs from the first day's opening to the last day's closing for a multi-day event", () => {
    const ld = eventJsonLd(publicEventFixture({ startDate: "2027-01-15", endDate: "2027-01-17", opensAt: "16:00", closesAt: "22:00" }))
    expect(ld).toMatchObject({ startDate: "2027-01-15T16:00:00+08:00", endDate: "2027-01-17T22:00:00+08:00" })
  })

  it("marks a canceled event", () => {
    const ld = eventJsonLd(publicEventFixture({ status: "canceled", canceled: { at: "2026-11-12T02:00:00Z", reason: null } }))
    expect(ld).toMatchObject({ eventStatus: "https://schema.org/EventCancelled" })
  })

  it("keeps a past event as it was, so it stays in search as an ended event", () => {
    const ld = eventJsonLd(publicEventFixture({ status: "completed" }))
    expect(ld).toMatchObject({ eventStatus: "https://schema.org/EventScheduled", startDate: "2026-11-14T17:00:00+08:00" })
  })

  it("names a pop-up's host as the organizer, linked to their vendor page", () => {
    expect(eventJsonLd(popupEventFixture())).toMatchObject({
      organizer: { "@type": "Organization", name: "Lola's Ukay", url: "https://creavent.test/vendors/lolas-ukay" },
    })
  })

  it("leaves out what the event doesn't have: an organizer page, a pin, a province, a cover", () => {
    const ld = eventJsonLd(
      publicEventFixture({ organizer: { ...publicEventFixture().organizer!, slug: null }, province: null, addressLine: null, coverUrl: null })
    )
    expect(ld).toMatchObject({
      image: ["https://creavent.test/opengraph-image"],
      location: { address: { "@type": "PostalAddress", addressLocality: "Davao City", addressCountry: "PH" } },
      organizer: { "@type": "Organization", name: "Sari-Sari Collective" },
    })
    const json = JSON.stringify(ld)
    expect(json).not.toMatch(/addressRegion|streetAddress|geo|"url":"https:\/\/creavent\.test\/organizers/)
  })

  it("makes a cover the API serves itself an absolute address", () => {
    expect(eventJsonLd(publicEventFixture({ coverUrl: "/api/files/public/event_cover/1.webp" }))).toMatchObject({
      image: ["https://creavent.test/api/files/public/event_cover/1.webp"],
    })
  })

  it("is nothing while the event has no dates", () => {
    expect(eventJsonLd(publicEventFixture({ startDate: null, endDate: null, opensAt: null, closesAt: null }))).toBeNull()
  })
})

describe("organizationJsonLd", () => {
  it("links an organizer or vendor page to their social pages", () => {
    expect(
      organizationJsonLd({ name: "Sari-Sari Collective", path: "/organizers/sari-sari-collective", logo: null, description: "Night markets.", sameAs: ["https://facebook.example.test/ss"] })
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Sari-Sari Collective",
      url: "https://creavent.test/organizers/sari-sari-collective",
      description: "Night markets.",
      sameAs: ["https://facebook.example.test/ss"],
    })
  })

  it("makes a logo the API serves itself an absolute address", () => {
    expect(organizationJsonLd({ name: "Lola's Ukay", path: "/vendors/lolas-ukay", logo: "/api/files/public/avatar/1.webp", description: null, sameAs: [] })).toMatchObject({
      logo: "https://creavent.test/api/files/public/avatar/1.webp",
    })
  })
})

describe("siteJsonLd", () => {
  it("describes Creavent and its website with the brand line", () => {
    expect(BRAND_LINE).toBe("Creavent: find markets to sell at, manage your events, and shop local markets.")
    expect(siteJsonLd()).toEqual([
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Creavent",
        url: "https://creavent.test",
        logo: "https://creavent.test/apple-icon.png",
        description: BRAND_LINE,
      },
      { "@context": "https://schema.org", "@type": "WebSite", name: "Creavent", url: "https://creavent.test", description: BRAND_LINE },
    ])
  })
})

// docs/seo-plan.md, PR 3: the questions on /for-vendors and /for-organizers.
describe("faqJsonLd", () => {
  it("lists each question with its answer", () => {
    expect(faqJsonLd([{ q: "Is it free?", a: "Creavent is free for founding users." }])).toEqual({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [{ "@type": "Question", name: "Is it free?", acceptedAnswer: { "@type": "Answer", text: "Creavent is free for founding users." } }],
    })
  })
})
