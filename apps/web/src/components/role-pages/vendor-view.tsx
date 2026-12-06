"use client"

import type { VendorEventCard } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { useSyncExternalStore } from "react"

import { Button } from "@/components/ui/button"
import { EventCard } from "@/components/vendor-events/browse-events"
import { api } from "@/lib/api"
import { useMe } from "@/lib/queries"

// The parts of /for-vendors a signed-in vendor sees differently. The page is
// cached and served signed out, as Google sees it, so the first render in the
// browser matches that HTML even when the query cache already knows the user;
// the vendor's view replaces it after (like the event page, sitemap §3).
const noSubscribe = () => () => {}

function useIsVendor() {
  const me = useMe()
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false)
  return Boolean(hydrated && me.data?.roles.some((r) => r.role === "vendor"))
}

// Sign up as a vendor, or Vendor events for someone who already sells.
export function VendorCta({ brand }: { brand?: boolean }) {
  const vendor = useIsVendor()
  return (
    <Button asChild variant={brand && !vendor ? "brand" : "primary"} className="max-md:w-full">
      {vendor ? <Link href="/vendor/events">Go to Vendor events</Link> : <Link href="/signup?as=vendor">Sign up as a vendor</Link>}
    </Button>
  )
}

export function ReadyText() {
  return useIsVendor() ? "Your shop profile is ready. Apply from any market's page." : "Make your shop profile in a few minutes. You can apply as soon as it's done."
}

const markets = (n: number) => `${n} ${n === 1 ? "market is" : "markets are"}`

// Markets looking for vendors: a count for everyone (no event details in the
// public page, docs/seo-plan.md §1), the call for vendors cards for a vendor.
export function OpenCalls({ count }: { count: number }) {
  const vendor = useIsVendor()
  const { data, isError } = useQuery({
    queryKey: ["vendor-events", {}],
    enabled: vendor,
    queryFn: async (): Promise<VendorEventCard[]> => {
      const { data, response } = await api.GET("/api/vendor/events", { params: { query: {} } })
      if (!data) throw new Error(`GET /api/vendor/events failed with ${response.status}`)
      return data.events
    },
  })
  const heading = (
    <h2 id="now-h" className="text-h2">
      Markets looking for vendors
    </h2>
  )

  if (!vendor) {
    return (
      <section aria-labelledby="now-h" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 md:p-6">
        {heading}
        {count > 0 ? (
          <p className="text-muted">
            <span className="font-semibold text-ink tabular-nums">{count}</span> {count === 1 ? "market is" : "markets are"} looking for vendors now. Sign up as a
            vendor to see them and apply.
          </p>
        ) : (
          <p className="text-muted">No markets are looking for vendors right now. Sign up as a vendor to apply when one opens.</p>
        )}
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
          <VendorCta />
          <p className="text-sm text-muted max-md:text-center">
            Have an account?{" "}
            <Link href="/login?next=/for-vendors" className="inline-flex min-h-11 items-center text-ink underline underline-offset-2 hover:decoration-2">
              Log in
            </Link>
          </p>
        </div>
      </section>
    )
  }

  const open = data?.filter((e) => e.acceptingApplications)
  return (
    <section aria-labelledby="now-h" className="flex flex-col gap-4 md:gap-5">
      <div className="flex flex-col gap-1.5">
        {heading}
        {open ? (
          <p className="max-w-[640px] text-muted">
            {open.length > 0 ? `${markets(open.length)} taking applications. Spots left are for your categories.` : "No markets are taking applications right now."}
          </p>
        ) : isError ? (
          <p className="text-muted">We couldn&apos;t load markets. Refresh to try again.</p>
        ) : (
          <p role="status" className="text-sm text-muted">
            Loading…
          </p>
        )}
      </div>
      {open && open.length > 0 && (
        <ul className="flex flex-col gap-4">
          {open.slice(0, 3).map((e) => (
            <li key={e.slug}>
              <EventCard event={e} heading="h3" />
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button asChild variant="secondary" className="max-md:w-full">
          <Link href="/vendor/events">See all in Vendor events</Link>
        </Button>
      </div>
    </section>
  )
}
