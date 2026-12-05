import type { Metadata } from "next"
import { Suspense } from "react"

import { marketRoute } from "@/components/market/market-routes"
import { MarketSkeleton } from "@/components/market/market-view"
import { Container } from "@/components/ui/container"
import { formatSchedule } from "@/lib/event-format"
import { getPublicEvent } from "@/lib/public-api"

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export async function generateMetadata({ params }: PageProps<"/events/[slug]/shop">): Promise<Metadata> {
  const data = await getPublicEvent((await params).slug)
  if (!data || data.page.view !== "public" || data.page.event.host) return { title: "Shop online · Creavent", robots: { index: false } }
  const e = data.page.event
  const description = [formatSchedule(e), [e.venueName, e.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ")
  // Out of search until real payments go live (docs/seo-plan.md, the event shop decision).
  return {
    title: `Shop ${e.name} · Creavent`,
    description,
    robots: { index: false },
    openGraph: { title: `Shop ${e.name}`, description, type: "website", siteName: "Creavent", images: e.coverUrl ? [{ url: e.coverUrl, width: 1600, height: 900 }] : [] },
  }
}

async function View({ params, searchParams }: PageProps<"/events/[slug]/shop">) {
  const [{ slug }, raw] = await Promise.all([params, searchParams])
  return marketRoute(slug, { category: one(raw.category), q: one(raw.q)?.slice(0, 100), view: one(raw.view) === "items" ? "items" : undefined })
}

// /events/[slug]/shop: the market's online page (docs/event-shop/02 P3). The
// data is cached for everyone; the filters are read per request.
export default function MarketPage(props: PageProps<"/events/[slug]/shop">) {
  return (
    <Container className="py-6 md:py-10">
      <Suspense fallback={<MarketSkeleton />}>
        <View {...props} />
      </Suspense>
    </Container>
  )
}
