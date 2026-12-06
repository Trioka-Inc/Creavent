// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getSitemap } from "@/lib/public-api"
import sitemap from "./sitemap"

vi.mock("@/lib/public-api", () => ({ getSitemap: vi.fn() }))
vi.mock("next/server", () => ({ connection: vi.fn() }))

beforeEach(() => vi.stubEnv("SITE_URL", "https://creavent.test"))
afterEach(() => vi.unstubAllEnvs())

// sitemap.xml (docs/seo-plan.md, PR 1). Which events, organizers, and
// vendors are public is the API's to decide: drafts, hidden events, and
// events only open to vendors never reach this list (public-sitemap.int-spec.ts).
describe("sitemap.xml", () => {
  it("lists the listing, the landing pages, the static pages, and every public event, organizer, and vendor page with when it changed", async () => {
    vi.mocked(getSitemap).mockResolvedValue({
      events: [{ slug: "matina-night-flea", updatedAt: "2026-11-10T02:00:00.000Z" }],
      organizers: [{ slug: "sari-sari-collective", updatedAt: "2026-10-01T02:00:00.000Z" }],
      vendors: [{ slug: "lolas-ukay", updatedAt: "2026-09-01T02:00:00.000Z" }],
    })

    expect(await sitemap()).toEqual([
      { url: "https://creavent.test/" },
      { url: "https://creavent.test/flea-markets" },
      { url: "https://creavent.test/bazaars" },
      { url: "https://creavent.test/pop-ups" },
      { url: "https://creavent.test/this-weekend" },
      { url: "https://creavent.test/for-vendors" },
      { url: "https://creavent.test/for-organizers" },
      { url: "https://creavent.test/approved" },
      { url: "https://creavent.test/terms" },
      { url: "https://creavent.test/privacy" },
      { url: "https://creavent.test/support" },
      { url: "https://creavent.test/events/matina-night-flea", lastModified: "2026-11-10T02:00:00.000Z" },
      { url: "https://creavent.test/organizers/sari-sari-collective", lastModified: "2026-10-01T02:00:00.000Z" },
      { url: "https://creavent.test/vendors/lolas-ukay", lastModified: "2026-09-01T02:00:00.000Z" },
    ])
  })

  it("never lists the shop, booth, or signed-in pages", async () => {
    vi.mocked(getSitemap).mockResolvedValue({ events: [{ slug: "matina-night-flea", updatedAt: "2026-11-10T02:00:00.000Z" }], organizers: [], vendors: [] })

    const urls = (await sitemap()).map((e) => e.url)

    expect(urls.filter((u) => /\/shop|\/vendor\/|\/organizer\/|\/admin|\/account|\/login/.test(u))).toEqual([])
  })
})
