import type { Metadata } from "next"
import { Suspense } from "react"

import { ReportLink } from "@/components/reports/report-link"
import { NotFoundView } from "@/components/public/not-found-view"
import { VendorPageView } from "@/components/public/vendor-page"
import { Container } from "@/components/ui/container"
import { JsonLd } from "@/components/public/json-ld"
import { getPublicConfig, getVendorPage } from "@/lib/public-api"
import { DEFAULT_OG_IMAGE, organizationJsonLd } from "@/lib/seo"

export async function generateMetadata({ params }: PageProps<"/vendors/[slug]">): Promise<Metadata> {
  const page = await getVendorPage((await params).slug)
  if (!page) return { title: "Vendor · Creavent", robots: { index: false } }
  const v = page.vendor
  const description = v.description ?? `${v.shopName} sells ${v.categories.join(", ").toLowerCase() || "at markets on Creavent"}.`
  const image = v.photos[0] ?? v.avatarUrl
  return {
    title: `${v.shopName} · Creavent`,
    description,
    alternates: { canonical: `/vendors/${v.slug}` },
    openGraph: { title: v.shopName, description, siteName: "Creavent", type: "profile", images: [image ? { url: image } : DEFAULT_OG_IMAGE] },
  }
}

async function View({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [page, config] = await Promise.all([getVendorPage(slug), getPublicConfig()])
  if (!page) return <NotFoundView what="vendor" />
  const v = page.vendor
  return (
    <>
      <JsonLd data={organizationJsonLd({ name: v.shopName, path: `/vendors/${v.slug}`, logo: v.avatarUrl, description: v.description, sameAs: v.socialLinks })} />
      <VendorPageView
        page={page}
        supportEmail={config.supportEmail}
        report={<ReportLink targetType="vendor" targetId={v.id} supportEmail={config.supportEmail} />}
      />
    </>
  )
}

// /vendors/[slug] (spec §7.2). Reached from an event's vendor list or a
// shared link; there is no vendor directory.
export default function VendorPage({ params }: PageProps<"/vendors/[slug]">) {
  return (
    <Container className="py-6 md:py-12">
      <Suspense>
        <View params={params} />
      </Suspense>
    </Container>
  )
}
