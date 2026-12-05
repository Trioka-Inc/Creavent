import type { MetadataRoute } from "next"

import { siteUrl } from "@/lib/seo"

// robots.txt (docs/seo-plan.md, PR 1): the public pages are open; signed-in
// areas, the event shop, and the sign-in pages aren't. "/vendor" and
// "/organizer" end with "/" or "$", so the public "/vendors/..." and
// "/organizers/..." pages stay open.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/vendor$",
        "/vendor/",
        "/organizer$",
        "/organizer/",
        "/admin",
        "/account",
        "/onboarding",
        "/orders",
        "/dev",
        "/internal",
        "/events/*/shop",
        "/login",
        "/signup",
        "/forgot-password",
        "/reset-password",
        "/verify-email",
      ],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
  }
}
