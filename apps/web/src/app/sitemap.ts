import type { MetadataRoute } from "next"
import { connection } from "next/server"

import { landings } from "@/lib/landing"
import { getSitemap } from "@/lib/public-api"
import { siteUrl } from "@/lib/seo"

// sitemap.xml (docs/seo-plan.md, PR 1): the listing, the landing pages (PR 2),
// the static pages, and every public event, organizer, and vendor page with
// when it last changed.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Read when asked, not while building: the build has no API to call.
  await connection()
  const base = siteUrl()
  const { events, organizers, vendors } = await getSitemap()
  return [
    ...["/", ...landings.map((l) => l.path), "/for-vendors", "/for-organizers", "/approved", "/terms", "/privacy", "/support"].map((path) => ({ url: `${base}${path}` })),
    ...events.map((e) => ({ url: `${base}/events/${e.slug}`, lastModified: e.updatedAt })),
    ...organizers.map((o) => ({ url: `${base}/organizers/${o.slug}`, lastModified: o.updatedAt })),
    ...vendors.map((v) => ({ url: `${base}/vendors/${v.slug}`, lastModified: v.updatedAt })),
  ]
}
