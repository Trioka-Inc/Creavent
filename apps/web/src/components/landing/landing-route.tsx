import type { Metadata } from "next"
import { connection } from "next/server"

import { listingHref } from "@/components/listing/listing-view"
import { landings } from "@/lib/landing"
import { getListing, getPastEvents } from "@/lib/public-api"
import { DEFAULT_OG_IMAGE } from "@/lib/seo"

import { LandingView } from "./landing-view"

export type LandingPath = "/flea-markets" | "/bazaars" | "/pop-ups" | "/this-weekend"

// The landing page's events, from the cached listing under its tags, so the
// revalidation on publish covers it (docs/architecture.md §8). Read when
// asked, not while building: the build has no API to call.
async function load(path: LandingPath) {
  await connection()
  const landing = landings.find((l) => l.path === path)!
  const listing = await getListing(listingHref(landing.filter).slice(2))
  return { landing, listing }
}

export async function landingMetadata(path: LandingPath): Promise<Metadata> {
  const { landing, listing } = await load(path)
  return {
    title: `${landing.name} · Creavent`,
    description: landing.description,
    alternates: { canonical: landing.path },
    // Hidden from search while nothing is coming up (docs/seo-plan.md, PR 2).
    ...(listing.events.length ? {} : { robots: { index: false } }),
    openGraph: { title: landing.name, description: landing.description, siteName: "Creavent", type: "website", images: [DEFAULT_OG_IMAGE] },
  }
}

export async function landingRoute(path: LandingPath) {
  const { landing, listing } = await load(path)
  const past = listing.events.length ? null : (await getPastEvents("type" in landing.filter ? landing.filter.type : undefined)).events
  return <LandingView landing={landing} listing={listing} past={past} />
}
