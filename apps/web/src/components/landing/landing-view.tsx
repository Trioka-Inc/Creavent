import type { Listing, ListingCard } from "@creavent/shared"
import Link from "next/link"

import { cardGrid, EventCard, FilterLink } from "@/components/listing/listing-view"
import { PastRow } from "@/components/public/organizer-page"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Container } from "@/components/ui/container"
import { eventDays } from "@/lib/event-format"
import { landings, type Landing } from "@/lib/landing"

// A landing page (docs/seo-plan.md, PR 2, mockup SeoLanding): the upcoming
// event cards right under the heading, then a short intro and links to the
// other landing pages. With nothing coming up, `past` holds the latest past
// events to show instead.
export function LandingView({ landing, listing, past }: { landing: Landing; listing: Listing; past: ListingCard[] | null }) {
  const count = listing.events.length
  return (
    <Container className="flex flex-col gap-10 pb-12 md:gap-14 md:pb-16">
      <section className="flex flex-col gap-3 pt-6 md:gap-4 md:pt-14">
        <h1 className="max-w-[680px] text-display text-balance">{landing.name}</h1>
        <p className="max-w-[560px] text-muted md:text-body-lg">{past ? landing.emptyLede : landing.lede}</p>
      </section>

      {past ? (
        <>
          <Alert className="bg-sunken text-ink">
            <span>
              <span className="font-semibold">{landing.emptyNote}</span>
              {" New ones show here as soon as they're announced."}
              {past.length > 0 && " Until then, here are the latest ones."}
            </span>
          </Alert>
          {past.length > 0 && (
            <section aria-labelledby="past-h" className="flex flex-col gap-4 md:gap-5">
              <div className="flex items-baseline gap-3">
                <h2 id="past-h" className="text-h3 md:text-h2">
                  {landing.pastHeading}
                </h2>
                <span className="text-sm text-muted">{`${past.length} most recent`}</span>
              </div>
              <ul className="overflow-hidden rounded-lg border border-border bg-surface">
                {past.map((e) => (
                  <PastRow
                    key={e.slug}
                    e={e}
                    detail={[e.startDate?.slice(0, 4), eventDays(e) > 1 ? `${eventDays(e)} days` : null, [e.venueName, e.city].filter(Boolean).join(", ")]
                      .filter(Boolean)
                      .join(" · ")}
                    trailing={
                      <span className="hidden md:inline-flex">
                        <Badge dot={false}>{e.typeName}</Badge>
                      </span>
                    }
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <section aria-labelledby="up-h" className="flex flex-col gap-4 md:gap-5">
          <div className="flex items-baseline gap-3">
            <h2 id="up-h" className="text-h3 md:text-h2">
              {landing.upcomingHeading}
            </h2>
            <span className="text-sm text-muted">{`${count} ${landing.noun[count === 1 ? 0 : 1]}`}</span>
          </div>
          <ul className={cardGrid(count)}>
            {listing.events.map((e, i) => (
              <EventCard key={e.slug} e={e} enter={i < 3 ? i * 40 : undefined} lazy={i >= 3} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="about-h" className="flex max-w-[680px] flex-col gap-3">
        <h2 id="about-h" className="text-h2">
          {landing.aboutHeading}
        </h2>
        {landing.about.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>

      <section aria-labelledby="more-h" className="flex flex-col gap-3">
        <h2 id="more-h" className="text-h3">
          More to browse
        </h2>
        <nav aria-label="Market types" className="flex flex-wrap gap-2">
          {landings.map((l) => (
            <FilterLink key={l.path} href={l.path} current={l.path === landing.path}>
              {l.name}
            </FilterLink>
          ))}
        </nav>
        {/* /for-vendors arrives with docs/seo-plan.md PR 3. */}
        <p className="text-muted">
          Selling?{" "}
          <Link href="/for-vendors" className="text-ink underline underline-offset-2 hover:decoration-2">
            See markets looking for vendors
          </Link>
        </p>
      </section>
    </Container>
  )
}
