import type { ListingCard, PublicEvent } from "@creavent/shared"

import { getOrganizerPage, getVendorPage } from "@/lib/public-api"

// "Next from" on an ended event (docs/seo-plan.md, PR 4): the organizer's
// upcoming events, or a pop-up host's, read from their public page, so they
// are cached and refreshed under that page's tags.
export async function upcomingFrom(e: PublicEvent): Promise<ListingCard[]> {
  if (e.status !== "completed") return []
  if (e.host) return e.host.slug ? ((await getVendorPage(e.host.slug))?.upcoming ?? []) : []
  return e.organizer?.slug ? ((await getOrganizerPage(e.organizer.slug))?.upcoming ?? []) : []
}
