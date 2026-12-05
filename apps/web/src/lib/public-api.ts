import type { Listing, PastEvents, PublicConfig, PublicEventResponse, PublicMarketResponse, PublicOrganizerPage, PublicSitemap, PublicVendorPage } from "@creavent/shared"
import { cacheLife, cacheTag } from "next/cache"

// Server-side reads of the public pages (architecture §8). Each response is
// cached under the tags the API lists, until the API asks for those tags to
// be refreshed (decision Q1). The browser never calls these.
const apiUrl = () => process.env.API_URL ?? "http://localhost:3001"

async function getJson<T>(path: string): Promise<T | null> {
  const res = await fetch(`${apiUrl()}${path}`, { cache: "no-store" })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GET ${path} failed with ${res.status}`)
  return (await res.json()) as T
}

// A missing page is kept a minute only: it has no tags yet, and may soon be
// announced or created.
function cacheMissing() {
  cacheLife({ stale: 60, revalidate: 60, expire: 60 })
}

export async function getPublicEvent(slug: string) {
  "use cache"
  const data = await getJson<PublicEventResponse>(`/api/public/events/${encodeURIComponent(slug)}`)
  if (!data) {
    cacheMissing()
    return null
  }
  cacheLife("max")
  cacheTag(...data.tags)
  return data
}

// The market's online page (docs/event-shop/01-data-and-api.md §5.2), under the
// event's tags: product changes refresh them, and "sold out" is a time the
// browser compares with now, so the cache never freezes it.
export async function getMarket(slug: string) {
  "use cache"
  const data = await getJson<PublicMarketResponse>(`/api/public/events/${encodeURIComponent(slug)}/market`)
  if (!data) {
    cacheMissing()
    return null
  }
  cacheLife("max")
  cacheTag(...data.tags)
  return data
}

// The event listing for one set of filters. Also refreshed every 15 minutes,
// so "today", the weekend groups, and ended events roll over by themselves.
export async function getListing(search: string) {
  "use cache"
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 })
  const data = await getJson<Listing>(`/api/public/events${search ? `?${search}` : ""}`)
  if (!data) throw new Error("GET /api/public/events failed")
  cacheTag(...data.tags)
  return data
}

// The latest past events of a type, or of any, for a landing page with
// nothing coming up (docs/seo-plan.md, PR 2). Kept as long as the listing.
export async function getPastEvents(type?: string) {
  "use cache"
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 })
  const data = await getJson<PastEvents>(`/api/public/past-events${type ? `?type=${encodeURIComponent(type)}` : ""}`)
  if (!data) throw new Error("GET /api/public/past-events failed")
  cacheTag(...data.tags)
  return data
}

export async function getOrganizerPage(slug: string) {
  "use cache"
  const data = await getJson<PublicOrganizerPage>(`/api/public/organizers/${encodeURIComponent(slug)}`)
  if (!data) {
    cacheMissing()
    return null
  }
  // Upcoming events move to Past as days go by.
  cacheLife("days")
  cacheTag(...data.tags)
  return data
}

export async function getVendorPage(slug: string) {
  "use cache"
  const data = await getJson<PublicVendorPage>(`/api/public/vendors/${encodeURIComponent(slug)}`)
  if (!data) {
    cacheMissing()
    return null
  }
  cacheLife("days")
  cacheTag(...data.tags)
  return data
}

// Every public event, organizer, and vendor page, for sitemap.xml
// (docs/seo-plan.md, PR 1). Kept an hour: search engines read it rarely.
export async function getSitemap() {
  "use cache"
  cacheLife("hours")
  const data = await getJson<PublicSitemap>("/api/public/sitemap")
  if (!data) throw new Error("GET /api/public/sitemap failed")
  return data
}

export async function getPublicConfig() {
  "use cache"
  cacheLife("hours")
  const data = await getJson<PublicConfig>("/api/public-config")
  if (!data) throw new Error("GET /api/public-config failed")
  return data
}
