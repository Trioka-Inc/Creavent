import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { ShopToday, ShopTodaySkeleton } from "@/components/listing/shop-today"
import { BoothView } from "@/components/market/booth-view"
import { MarketSkeleton, MarketView } from "@/components/market/market-view"
import { Container } from "@/components/ui/container"

import { datasets, load, type Dataset } from "./fixtures"

export const metadata: Metadata = { title: "Market worst case · Creavent", robots: { index: false } }

const views = ["market", "items", "booth", "sheet", "home", "loading"] as const
type View = (typeof views)[number]
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

async function Harness({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The fixtures read the clock, so render per request.
  await connection()
  const raw = await searchParams
  const asked = one(raw.data)
  const data: Dataset = asked && asked in datasets ? (asked as Dataset) : "demo"
  const view = (views as readonly string[]).includes(one(raw.view) ?? "") ? (one(raw.view) as View) : "market"
  const { event, market, first } = load(data)
  const href = (next: Partial<{ data: Dataset; view: View }>) => {
    const v = next.view ?? view
    const d = next.data ?? data
    const s = new URLSearchParams({ data: d, view: v })
    const open = v === "sheet" ? load(d).firstProduct : undefined
    if (open) s.set("product", open.id)
    return `/dev/market?${s}`
  }
  return (
    <>
      <Container className="py-6 md:py-10">
        {view === "loading" ? (
          // The placeholders shown while the pages stream in: home's Shop today, the market page, a booth.
          <div className="flex flex-col gap-12">
            <ShopTodaySkeleton />
            <MarketSkeleton />
            <MarketSkeleton booth />
          </div>
        ) : view === "home" ? (
          // Shop today on the home page (B3c), with this dataset as today's market.
          <ShopToday markets={market ? [{ event: { ...event, organizer: { displayName: event.organizer?.displayName ?? "", approved: false }, isPopup: false, shopOnline: true }, vendors: market.vendors }] : []} />
        ) : view === "market" || view === "items" || !market ? (
          <MarketView event={event} market={market} query={{ category: one(raw.category), q: one(raw.q), view: view === "items" ? "items" : undefined }} />
        ) : (
          <BoothView key={`${data}-${view}`} event={event} vendor={first ?? null} />
        )}
      </Container>
      {/* The toggle is chrome, not the design under test (break-ui). */}
      <div className="fixed bottom-3 left-1/2 z-[60] flex max-w-[calc(100vw-16px)] -translate-x-1/2 flex-col gap-1 rounded-lg bg-[#e5e5e5] p-1 font-[system-ui] text-[12px] text-[#000] shadow-md">
        <div className="flex gap-1 overflow-x-auto">
          {(Object.keys(datasets) as Dataset[]).map((d) => (
            <Link key={d} href={href({ data: d })} className={`rounded-md px-2 py-1 whitespace-nowrap no-underline ${d === data ? "bg-[#fff]" : ""}`}>
              {datasets[d].label}
            </Link>
          ))}
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {views.map((v) => (
            <Link key={v} href={href({ view: v })} className={`rounded-md px-2 py-1 whitespace-nowrap no-underline ${v === view ? "bg-[#fff]" : ""}`}>
              {v}
            </Link>
          ))}
        </div>
      </div>
    </>
  )
}

// Dev-only break-ui harness for the market screens (docs/event-shop/04 §3):
// the real components with fixture data. Not served in production.
export default function DevMarketPage({ searchParams }: PageProps<"/dev/market">) {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <Suspense>
      <Harness searchParams={searchParams} />
    </Suspense>
  )
}
