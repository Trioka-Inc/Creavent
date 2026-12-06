// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import robots from "./robots"

beforeEach(() => vi.stubEnv("SITE_URL", "https://creavent.test"))
afterEach(() => vi.unstubAllEnvs())

// Whether a path is blocked, read as Google does: a prefix match, "*" for any
// characters, and "$" for the end of the address.
function blocks(path: string) {
  const { disallow } = robots().rules as { disallow: string[] }
  return disallow.some((rule) => new RegExp(`^${rule.replace(/[.?+()[\]{}|\\^]/g, "\\$&").replace(/\*/g, ".*")}`).test(path))
}

// robots.txt (docs/seo-plan.md, PR 1).
describe("robots.txt", () => {
  it("allows everything else and points to the sitemap", () => {
    const r = robots()

    expect(r.sitemap).toBe("https://creavent.test/sitemap.xml")
    expect(r.rules).toMatchObject({ userAgent: "*", allow: "/" })
  })

  it("blocks the signed-in areas and the sign-in pages", () => {
    for (const path of [
      "/vendor",
      "/vendor/orders",
      "/organizer",
      "/organizer/events/1",
      "/admin",
      "/admin/users",
      "/account",
      "/onboarding",
      "/orders/1",
      "/dev/ui",
      "/internal/revalidate",
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
      "/verify-email",
    ]) {
      expect(blocks(path), path).toBe(true)
    }
  })

  // The shop, booth, and checkout pages stay crawlable, so search engines see their noindex.
  it("leaves the public pages open, the organizer and vendor pages and the shop included", () => {
    for (const path of ["/", "/?type=bazaar", "/events/matina-night-flea", "/organizers/sari-sari-collective", "/vendors/lolas-ukay", "/approved", "/terms", "/privacy", "/support", "/opengraph-image", "/events/matina-night-flea/shop", "/events/matina-night-flea/shop/lolas-ukay", "/events/matina-night-flea/shop/checkout"]) {
      expect(blocks(path), path).toBe(false)
    }
  })
})
