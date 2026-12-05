import type { Metadata } from "next"
import { Suspense } from "react"

import { CanceledNoticeView, NotPublicView, PublicEventView } from "@/components/public/public-event"
import { ReportLink } from "@/components/reports/report-link"
import { NotFoundView } from "@/components/public/not-found-view"
import { EventPageView } from "@/components/vendor-events/event-page"
import { JsonLd } from "@/components/public/json-ld"
import { Container } from "@/components/ui/container"
import { getPublicConfig, getPublicEvent } from "@/lib/public-api"
import { DEFAULT_OG_IMAGE, eventDescription, eventJsonLd, eventTitle } from "@/lib/seo"
import { upcomingFrom } from "@/lib/upcoming-from"

// Open Graph tags, so a link shared on Facebook shows the cover, name, and
// date (architecture §8). The title carries the event's type and city
// (docs/seo-plan.md, PR 1).
export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const { slug } = await params
  const data = await getPublicEvent(slug)
  if (!data || data.page.view !== "public") return { title: "Event · Creavent", robots: { index: false } }
  const e = data.page.event
  const title = eventTitle(e)
  const description = eventDescription(e)
  return {
    title: `${title} · Creavent`,
    description,
    alternates: { canonical: `/events/${e.slug}` },
    openGraph: { title, description, type: "website", siteName: "Creavent", images: [e.coverUrl ? { url: e.coverUrl, width: 1600, height: 900 } : DEFAULT_OG_IMAGE] },
  }
}

async function View({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [data, config] = await Promise.all([getPublicEvent(slug), getPublicConfig()])
  const page = data?.page
  const upcoming = page?.view === "public" ? await upcomingFrom(page.event) : []
  return (
    // The cached public page for everyone; a signed-in viewer's own view
    // replaces it in the browser (sitemap §3).
    <EventPageView slug={slug} supportEmail={config.supportEmail} upcoming={upcoming}>
      {!page ? (
        <NotFoundView what="event" />
      ) : page.view === "public" ? (
        <>
          <JsonLd data={eventJsonLd(page.event)} />
          <PublicEventView
            event={page.event}
            supportEmail={config.supportEmail}
            upcoming={upcoming}
            report={<ReportLink targetType="event" noun={page.event.host ? "pop-up" : "event"} targetId={page.event.id} supportEmail={config.supportEmail} />}
          />
        </>
      ) : page.view === "not_public" ? (
        <NotPublicView />
      ) : (
        <CanceledNoticeView {...page} />
      )}
    </EventPageView>
  )
}

export default function EventPage({ params }: PageProps<"/events/[slug]">) {
  return (
    <Container className="py-6 md:py-10">
      <Suspense>
        <View params={params} />
      </Suspense>
    </Container>
  )
}
