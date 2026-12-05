import { listingQuerySchema, listingWhenSchema, type Listing } from "@creavent/shared"
import type { Metadata } from "next"
import { Suspense } from "react"

import { listingHref, ListingView, type ListingParams } from "@/components/listing/listing-view"
import { JsonLd } from "@/components/public/json-ld"
import { ShopToday, ShopTodaySkeleton } from "@/components/listing/shop-today"
import { listingCanonical } from "@/lib/landing"
import { getListing } from "@/lib/public-api"
import { monthDays, shopsToday } from "@/lib/listing"
import { DEFAULT_OG_IMAGE, siteJsonLd } from "@/lib/seo"
import { todaysMarkets } from "@/lib/shop-today"

export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  return {
    title: "Creavent · Markets, bazaars and pop-ups in Davao",
    description: "Find flea markets, bazaars and pop-ups in Davao, and who's selling. Vendor and exhibitor management for organizers.",
    // Filters are query parameters: an address that matches a landing page points to it, every other one to the
    // plain listing (docs/seo-plan.md, PR 2).
    alternates: { canonical: listingCanonical(readParams(await searchParams)) },
    openGraph: { title: "Markets, bazaars and pop-ups in Davao", siteName: "Creavent", type: "website", images: [DEFAULT_OG_IMAGE] },
  }
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const monthPattern = /^\d{4}-\d{2}$/
const dayPattern = /^\d{4}-\d{2}-\d{2}$/

// Only the filters that make sense: anything else in the address is ignored.
function readParams(raw: Record<string, string | string[] | undefined>): ListingParams {
  const parsed = listingQuerySchema.safeParse({
    q: one(raw.q) || undefined,
    type: one(raw.type) || undefined,
    city: one(raw.city) || undefined,
    when: listingWhenSchema.safeParse(one(raw.when)).data,
    from: one(raw.from) || undefined,
    to: one(raw.to) || undefined,
  })
  const month = one(raw.month)
  const day = one(raw.day)
  return {
    ...(parsed.success ? parsed.data : {}),
    view: one(raw.view) === "calendar" ? "calendar" : undefined,
    month: month && monthPattern.test(month) ? month : undefined,
    day: day && dayPattern.test(day) ? day : undefined,
  }
}

async function TodaysMarkets({ listing }: { listing: Listing }) {
  return <ShopToday markets={await todaysMarkets(listing)} />
}

async function View({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = readParams(await searchParams)
  // The calendar shows a whole month, so it asks for that month's events.
  const apiParams: ListingParams = { q: params.q, type: params.type, city: params.city, when: params.when, from: params.from, to: params.to }
  if (params.view === "calendar") {
    const month = params.month ?? params.day?.slice(0, 7)
    if (month) {
      const days = monthDays(month).filter((d) => d.inMonth)
      Object.assign(apiParams, { when: "dates", from: days[0]!.date, to: days.at(-1)!.date })
    } else {
      Object.assign(apiParams, { when: undefined, from: undefined, to: undefined })
    }
  }
  const listing = await getListing(listingHref(apiParams).slice(2))
  // Shop today (B3c) on the plain list only: a filter or the calendar is a search for events. It streams in
  // after the listing, so a cold API delays it instead of dropping a market.
  const plain = !params.q && !params.type && !params.city && !params.when && !params.view
  const shopToday = plain && shopsToday(listing).length > 0 && (
    <Suspense fallback={<ShopTodaySkeleton />}>
      <TodaysMarkets listing={listing} />
    </Suspense>
  )
  return <ListingView listing={listing} shopToday={shopToday} query={params.view === "calendar" && !params.month ? { ...params, month: params.day?.slice(0, 7) } : params} />
}

// / (spec §7.3, flow 10).
export default function EventsPage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <JsonLd data={siteJsonLd()} />
      <Suspense>
        <View searchParams={searchParams} />
      </Suspense>
    </>
  )
}
