import type { Metadata } from "next"
import { Suspense } from "react"

import { ReportLink } from "@/components/reports/report-link"
import { NotFoundView } from "@/components/public/not-found-view"
import { OrganizerPageView } from "@/components/public/organizer-page"
import { Container } from "@/components/ui/container"
import { JsonLd } from "@/components/public/json-ld"
import { getOrganizerPage, getPublicConfig } from "@/lib/public-api"
import { DEFAULT_OG_IMAGE, organizationJsonLd } from "@/lib/seo"

export async function generateMetadata({ params }: PageProps<"/organizers/[slug]">): Promise<Metadata> {
  const page = await getOrganizerPage((await params).slug)
  if (!page) return { title: "Organizer · Creavent", robots: { index: false } }
  const o = page.organizer
  const description = o.about ?? `Events by ${o.displayName} on Creavent.`
  return {
    title: `${o.displayName} · Creavent`,
    description,
    alternates: { canonical: `/organizers/${o.slug}` },
    openGraph: { title: o.displayName, description, siteName: "Creavent", type: "profile", images: [o.logoUrl ? { url: o.logoUrl } : DEFAULT_OG_IMAGE] },
  }
}

async function View({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [page, config] = await Promise.all([getOrganizerPage(slug), getPublicConfig()])
  if (!page) return <NotFoundView what="organizer" />
  const o = page.organizer
  return (
    <>
      <JsonLd data={organizationJsonLd({ name: o.displayName, path: `/organizers/${o.slug}`, logo: o.logoUrl, description: o.about, sameAs: o.socialLinks })} />
      <OrganizerPageView
        page={page}
        supportEmail={config.supportEmail}
        report={<ReportLink targetType="organizer" targetId={o.id} supportEmail={config.supportEmail} />}
      />
    </>
  )
}

// /organizers/[slug] (spec §7.1).
export default function OrganizerPage({ params }: PageProps<"/organizers/[slug]">) {
  return (
    <Container className="py-6 md:py-12">
      <Suspense>
        <View params={params} />
      </Suspense>
    </Container>
  )
}
