import type { PublicEvent, PublicMarket } from "@creavent/shared"
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"

import { FilterLink, viewItem, viewOn } from "@/components/listing/listing-view"
import { BasketBar } from "@/components/ordering/booth-ordering"
import { EventStatusAlert, Stamp } from "@/components/public/public-event"
import { Button } from "@/components/ui/button"
import { SearchInput } from "@/components/ui/search-input"
import { formatSchedule } from "@/lib/event-format"
import { boothPath, filterMarket, marketPath, shopSummary, type MarketQuery } from "@/lib/market"
import { MarketOrdering } from "@/lib/ordering"
import { cn } from "@/lib/utils"

import { MarketStatus } from "./market-status"
import { ProductTileBody, tileAction } from "./product-tile"
import { ShopCard } from "./shop-card"
import { MarketVisitCount } from "./view-count"

// Chips stay 44 px tall from 760 px too (brief §13); the listing's are 40.
const chipHeight = "md:h-11"

function marketHref(slug: string, query: MarketQuery) {
  const search = new URLSearchParams()
  if (query.category) search.set("category", query.category)
  if (query.q) search.set("q", query.q)
  if (query.view) search.set("view", query.view)
  const s = search.toString()
  return s ? `${marketPath(slug)}?${s}` : marketPath(slug)
}

// The date stamp, name, schedule and venue, under a way back (02 §3.2).
export function MarketHeader({ event: e, back }: { event: PublicEvent; back: { href: string; label: string } }) {
  const past = e.status === "completed" || e.status === "canceled"
  return (
    <div className="flex flex-col gap-3">
      <Link href={back.href} className="-ml-1 inline-flex min-h-11 items-center gap-1.5 self-start px-1 text-label text-muted no-underline hover:text-ink">
        <ArrowLeftIcon aria-hidden="true" className="size-5" />
        {back.label}
      </Link>
      <header className="flex items-center gap-4">
        <Stamp s={e} past={past} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-h1 text-balance break-words">{e.name}</h1>
          {formatSchedule(e) && <p className="text-sm text-muted">{formatSchedule(e)}</p>}
          <p className="text-sm text-muted">{[e.venueName, e.city].filter(Boolean).join(", ")}</p>
        </div>
      </header>
    </div>
  )
}

// Shown while a market or booth page streams in on a slow phone, in the page's own sizes so little moves when it
// arrives. Market: the header, the search, the Shops and Items row and shop cards. Booth: the shop's header, its
// buttons and banner, and a two-column product grid.
export function MarketSkeleton({ booth = false }: { booth?: boolean }) {
  const block = "rounded-md bg-sunken"
  const line = (className: string) => <div className={cn(block, className)} />
  return (
    <div role="status" className="flex animate-pulse flex-col gap-5 md:gap-8">
      <span className="sr-only">{booth ? "Loading the shop…" : "Loading the market…"}</span>
      {booth ? (
        <div aria-hidden="true" className="flex flex-col gap-5">
          {line("h-11 w-56")}
          <div className="flex items-center gap-4">
            <div className="size-14 flex-none rounded-pill bg-sunken" />
            {line("h-7 w-1/2")}
          </div>
          <div className="flex gap-2">
            {line("h-8 w-16")}
            {line("h-8 w-32")}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {line("h-11")}
            {line("h-11")}
          </div>
          {line("h-11")}
          {line("h-6 w-28")}
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4 md:gap-x-4 md:gap-y-6">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex flex-col gap-2">
                <div className="aspect-square rounded-lg bg-sunken" />
                {line("h-5 w-3/4")}
                {line("h-5 w-1/3")}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div aria-hidden="true" className="flex flex-col gap-3">
            {line("h-11 w-32")}
            <div className="flex items-center gap-4">
              {line("h-15 w-14 flex-none")}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {line("h-7 w-3/4")}
                {line("h-4 w-1/2")}
                {line("h-4 w-2/3")}
              </div>
            </div>
          </div>
          <div aria-hidden="true" className="flex flex-col gap-3 md:gap-4">
            <div className="h-11 rounded-pill bg-sunken md:max-w-[420px]" />
            <div className="-mx-4 flex gap-2 border-b border-border px-4 py-2 md:mx-0 md:px-0 md:py-3">
              <div className="h-11 w-40 rounded-pill bg-sunken" />
              <div className="h-11 w-20 rounded-pill bg-sunken" />
            </div>
            <ul className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] md:gap-6">
              {[0, 1, 2].map((i) => (
                <li key={i} className="overflow-hidden rounded-lg border border-border bg-surface">
                  <div className="aspect-[2/1] bg-sunken" />
                  <ShopCardLines />
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}

// A shop card's three text lines (name, categories, items) at their real heights.
export function ShopCardLines() {
  return (
    <div className="flex flex-col gap-0.5 p-3 md:p-4">
      <div className="h-[22px] w-2/3 rounded-md bg-sunken" />
      <div className="h-5 w-1/2 rounded-md bg-sunken" />
      <div className="mt-1 h-5 w-1/3 rounded-md bg-sunken" />
    </div>
  )
}

// /events/[slug]/shop: the market's online page (docs/event-shop/02 P3,
// §3.2), shops first (B3c): shop cards, or every item in one grid. Server
// rendered from the cached market data. The filters and the view live in the
// address, like the event listing's.
export function MarketView({ event: e, market, query }: { event: PublicEvent; market: PublicMarket | null; query: MarketQuery }) {
  const result = market ? filterMarket(market.vendors, query) : null
  const listed = market?.vendors.some((v) => v.products.length > 0) ?? false
  const items = query.view === "items"
  const itemCount = result?.vendors.reduce((sum, v) => sum + v.products.length, 0) ?? 0
  return (
    <MarketOrdering slug={e.slug}>
    <div className="flex flex-col gap-5 md:gap-8">
      <MarketHeader event={e} back={{ href: `/events/${e.slug}`, label: "Event details" }} />
      {market && <MarketVisitCount slug={e.slug} />}
      <EventStatusAlert event={e} />
      {/* Worked out live in the browser, never from this cached page (00 §4, 02 P3). */}
      {e.status === "announced" && <MarketStatus slug={e.slug} className="-mt-1 md:-mt-4" />}

      {result && !listed && (
        <div className="flex flex-col items-start gap-3 rounded-lg bg-sunken p-5">
          <p>No products listed yet. Vendors may add some before the market.</p>
          <Button asChild variant="secondary">
            <Link href={`/events/${e.slug}`}>See the event</Link>
          </Button>
        </div>
      )}

      {result && listed && (
        <div className="flex flex-col gap-3 md:gap-4">
          <form role="search" action={marketPath(e.slug)} className="md:max-w-[420px]">
            <SearchInput name="q" defaultValue={query.q} enterKeyHint="search" aria-label="Search this market" placeholder="Search shops and items" />
            {result.category && <input type="hidden" name="category" value={result.category} />}
            {items && <input type="hidden" name="view" value="items" />}
          </form>

          {/* Shops or Items, then the category chips: one row that stays at the top while the list
              scrolls, except on a short screen (a phone held sideways), where it would cover most of it. */}
          <div className="sticky top-0 z-10 [@media(max-height:600px)]:static -mx-4 flex items-center gap-2 overflow-x-auto border-b border-border bg-canvas px-4 py-2 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:py-3 [&::-webkit-scrollbar]:hidden">
            <nav aria-label="Show" className="inline-flex flex-none gap-0.5 rounded-pill bg-sunken md:p-0.5">
              <Link href={marketHref(e.slug, { q: query.q, category: query.category })} aria-current={!items ? "page" : undefined} className={cn(viewItem, "gap-1.5 md:h-10", !items && viewOn)}>
                Shops <span className="tabular-nums">{result.vendors.length}</span>
              </Link>
              <Link href={marketHref(e.slug, { q: query.q, category: query.category, view: "items" })} aria-current={items ? "page" : undefined} className={cn(viewItem, "gap-1.5 md:h-10", items && viewOn)}>
                Items <span className="tabular-nums">{itemCount}</span>
              </Link>
            </nav>
            {result.categories.length > 1 && (
              <div role="group" aria-label="Filter by category" className="-my-1 flex flex-none gap-2 py-1 md:flex-1 md:flex-wrap md:px-1">
                <FilterLink href={marketHref(e.slug, { q: query.q, view: query.view })} current={result.category === null} count={result.total} className={chipHeight}>
                  All
                </FilterLink>
                {result.categories.map((c) => (
                  <FilterLink key={c.name} href={marketHref(e.slug, { q: query.q, category: c.name, view: query.view })} current={result.category === c.name} count={c.count} className={chipHeight}>
                    {c.name}
                  </FilterLink>
                ))}
              </div>
            )}
          </div>

          {result.vendors.length === 0 ? (
            <div className="flex flex-col items-start gap-3 py-4">
              <p className="text-body-lg break-words">{`Nothing matches “${query.q?.trim()}”.`}</p>
              <Button asChild variant="secondary">
                <Link href={marketHref(e.slug, { category: result.category ?? undefined, view: query.view })}>Clear search</Link>
              </Button>
            </div>
          ) : items ? (
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] md:gap-x-4 md:gap-y-6">
              {result.vendors.flatMap(({ vendor, products }) =>
                products.map((p) => (
                  <li key={p.id} className="min-w-0">
                    <Link href={`${boothPath(e.slug, vendor.slug)}?product=${p.id}`} className={tileAction}>
                      <ProductTileBody product={p} vendorProfileId={vendor.vendorProfileId} shopName={vendor.shopName} />
                    </Link>
                  </li>
                ))
              )}
            </ul>
          ) : (
            <ul className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] md:gap-6">
              {result.vendors.map(({ vendor }) => (
                <li key={vendor.vendorProfileId} className="min-w-0">
                  <ShopCard slug={e.slug} shop={shopSummary(vendor)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <BasketBar eventSlug={e.slug} floating />
    </div>
    </MarketOrdering>
  )
}
