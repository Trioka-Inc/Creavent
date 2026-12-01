import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"

import { MarketStatus } from "@/components/market/market-status"
import { ShopCardLines } from "@/components/market/market-view"
import { ProductPhoto } from "@/components/market/product-tile"
import { ShopCard } from "@/components/market/shop-card"
import { marketPath, shopSummary } from "@/lib/market"
import { MarketOrdering } from "@/lib/ordering"
import type { TodayMarket } from "@/lib/shop-today"

// The rail shows this many shops, then See all (B3c).
const RAIL = 12

const shopsLabel = (n: number) => `${n} ${n === 1 ? "shop" : "shops"}`

// Shop today's place while it streams in after the listing: one market's line, its status lines (the same
// reserved height as MarketStatus) and two shop cards, so the filters below barely move when it arrives.
export function ShopTodaySkeleton() {
  return (
    <section aria-labelledby="shop-today-h" className="flex flex-col gap-4 pb-8 md:gap-5 md:pb-12">
      <h2 id="shop-today-h" className="text-h3 md:text-h2">
        Shop today
      </h2>
      <div role="status" className="flex animate-pulse flex-col gap-3">
        <span className="sr-only">Loading today&apos;s markets…</span>
        <div aria-hidden="true" className="flex min-h-11 items-center gap-3">
          <div className="size-14 flex-none rounded-md bg-sunken" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="h-5 w-2/3 rounded-md bg-sunken" />
            <div className="h-4 w-1/3 rounded-md bg-sunken" />
          </div>
        </div>
        <div aria-hidden="true" className="flex h-12 flex-col gap-1 md:h-6">
          <div className="h-6 w-2/3 rounded-md bg-sunken" />
          <div className="h-5 w-1/3 rounded-md bg-sunken md:hidden" />
        </div>
        <div aria-hidden="true" className="flex gap-3 overflow-hidden py-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] md:gap-4">
          {[0, 1].map((i) => (
            <div key={i} className="w-[200px] flex-none overflow-hidden rounded-lg border border-border bg-surface md:w-auto">
              <div className="aspect-[4/3] bg-sunken" />
              <ShopCardLines />
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// Shop today on the home page (B3c): each market running today with an online
// shop, its live ordering status, and a rail of its shops with products, so a
// shopper reaches a booth in one tap. Shops without products are left out of
// the rail (it's for buying), not out of the count, which matches the market
// page's.
export function ShopToday({ markets }: { markets: TodayMarket[] }) {
  const shown = markets.map((m) => ({ ...m, shops: m.vendors.filter((v) => v.products.length > 0) })).filter((m) => m.shops.length > 0)
  if (shown.length === 0) return null
  return (
    <section aria-labelledby="shop-today-h" className="flex flex-col gap-4 pb-8 md:gap-5 md:pb-12">
      <h2 id="shop-today-h" className="text-h3 md:text-h2">
        Shop today
      </h2>
      {shown.map(({ event: e, vendors, shops }) => (
        // One live status read per market, for its line and its booths' "Buy at the booth".
        <MarketOrdering key={e.slug} slug={e.slug}>
        <div className="flex flex-col gap-3">
          <Link href={marketPath(e.slug)} className="flex min-h-11 items-center gap-3 text-ink no-underline">
            <ProductPhoto src={e.coverUrl ?? undefined} alt="" className="size-14 flex-none rounded-md" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h3 className="text-h3 break-words">{e.name}</h3>
              <span className="text-sm text-muted">{[shopsLabel(vendors.length), e.venueName].filter(Boolean).join(" · ")}</span>
            </div>
            <CaretRightIcon aria-hidden="true" className="size-5 flex-none text-muted" />
          </Link>
          {/* Read live, never from this cached page (00 §4). */}
          <MarketStatus slug={e.slug} />
          {/* A rail that scrolls inside itself on phones (never the page), a grid from 760 px. */}
          <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] md:gap-4 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
            {shops.slice(0, RAIL).map((v) => (
              <li key={v.vendorProfileId} className="w-[200px] flex-none snap-start md:w-auto">
                <ShopCard slug={e.slug} shop={shopSummary(v)} coverClassName="aspect-[4/3]" />
              </li>
            ))}
            {shops.length > RAIL && (
              <li className="w-[140px] flex-none snap-start md:w-auto">
                <Link
                  href={marketPath(e.slug)}
                  className="flex h-full min-h-28 items-center justify-center rounded-lg border border-dashed border-border-strong p-4 text-center text-label text-ink no-underline transition-transform duration-120 ease-out active:scale-[0.985]"
                >
                  {`See all ${vendors.length} shops`}
                </Link>
              </li>
            )}
          </ul>
        </div>
        </MarketOrdering>
      ))}
    </section>
  )
}
