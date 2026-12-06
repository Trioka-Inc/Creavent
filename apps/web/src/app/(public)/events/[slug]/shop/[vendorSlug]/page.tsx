import type { Metadata } from "next"
import { Suspense } from "react"

import { boothRoute } from "@/components/market/market-routes"
import { MarketSkeleton } from "@/components/market/market-view"
import { Container } from "@/components/ui/container"
import { getMarket } from "@/lib/public-api"

export async function generateMetadata({ params }: PageProps<"/events/[slug]/shop/[vendorSlug]">): Promise<Metadata> {
  const { slug, vendorSlug } = await params
  const market = await getMarket(slug)
  const vendor = market?.market.vendors.find((v) => v.slug === vendorSlug)
  if (!market || !vendor) return { title: "Shop online · Creavent", robots: { index: false } }
  const title = `${vendor.shopName} at ${market.market.name}`
  const image = vendor.products.find((p) => p.photoUrls.length > 0)?.photoUrls[0] ?? vendor.avatarUrl
  // Out of search until real payments go live (docs/seo-plan.md, the event shop decision).
  return {
    title: `${title} · Creavent`,
    robots: { index: false },
    description: `Booth ${vendor.slotLabel}. ${vendor.products.length} ${vendor.products.length === 1 ? "product" : "products"} listed.`,
    openGraph: { title, siteName: "Creavent", type: "website", images: image ? [{ url: image }] : [] },
  }
}

async function View({ params }: { params: Promise<{ slug: string; vendorSlug: string }> }) {
  const { slug, vendorSlug } = await params
  return boothRoute(slug, vendorSlug)
}

// /events/[slug]/shop/[vendorSlug]: a vendor's booth (docs/event-shop/02 P3).
export default function BoothPage({ params }: PageProps<"/events/[slug]/shop/[vendorSlug]">) {
  return (
    <Container className="py-6 md:py-10">
      <Suspense fallback={<MarketSkeleton booth />}>
        <View params={params} />
      </Suspense>
    </Container>
  )
}
