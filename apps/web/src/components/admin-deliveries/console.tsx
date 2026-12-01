"use client"

import type { AdminDeliveryRow } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"

import { deliveriesQuery } from "@/components/admin/queries"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { deliveryBadge, providerTag } from "@/lib/order-labels"
import { useServerNow } from "@/lib/server-clock"
import { cn } from "@/lib/utils"

type View = "needs_staff" | "active"

// Waiting longer than this shows in the warning colour (02 P9, proposed).
const LATE_MS = 5 * 60_000

export function paidAgo(paidAt: string | null, now: number) {
  if (!paidAt) return "Not paid"
  const min = Math.max(0, Math.floor((now - Date.parse(paidAt)) / 60_000))
  if (min < 1) return "Paid just now"
  return min < 60 ? `Paid ${min} min ago` : `Paid ${Math.floor(min / 60)} h ago`
}

// /admin/deliveries: the staff delivery console (docs/event-shop/02-flows-and-pages.md P9, §3.2). Every
// staff_maxim delivery waits in Needs staff until it is booked in Maxim, the earliest paid first. Refreshed
// every 5 seconds while the page is visible.
export function DeliveriesConsole() {
  const [view, setView] = React.useState<View>("needs_staff")
  const { data, isError } = useQuery({ ...deliveriesQuery(view), staleTime: 0, refetchInterval: 5000, refetchIntervalInBackground: false })
  const now = useServerNow(data?.serverTime, data?.receivedAt, 15_000)

  const body =
    isError && !data ? (
      <Alert tone="danger">We couldn&apos;t load the deliveries. Refresh to try again.</Alert>
    ) : !data ? (
      <p role="status" className="text-sm text-muted">
        Loading…
      </p>
    ) : data.deliveries.length === 0 ? (
      <p className="rounded-lg border border-dashed border-border-strong p-6 text-body">{view === "needs_staff" ? "Nothing needs staff right now." : "No deliveries in progress."}</p>
    ) : (
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(min(360px,100%),1fr))]">
        {data.deliveries.map((d) => (
          <li key={d.id}>
            <DeliveryCard d={d} now={now} waiting={view === "needs_staff"} />
          </li>
        ))}
      </ul>
    )

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h1">Deliveries</h1>
      <Tabs value={view} onValueChange={(v) => setView(v as View)} className="gap-4">
        <TabsList>
          <TabsTrigger value="needs_staff">
            Needs staff <TabCount>{data?.counts.needsStaff ?? ""}</TabCount>
          </TabsTrigger>
          <TabsTrigger value="active">
            In progress <TabCount>{data?.counts.active ?? ""}</TabCount>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="needs_staff">{body}</TabsContent>
        <TabsContent value="active">{body}</TabsContent>
      </Tabs>
    </div>
  )
}

function DeliveryCard({ d, now, waiting }: { d: AdminDeliveryRow; now: number; waiting: boolean }) {
  const titleId = React.useId()
  const late = waiting && d.order.paidAt !== null && now - Date.parse(d.order.paidAt) > LATE_MS
  const badge = deliveryBadge[d.status]
  const tag = providerTag[d.provider]
  return (
    <article aria-labelledby={titleId} className={cn("relative flex h-full flex-col gap-2 rounded-lg border border-border bg-surface p-4", late && "border-l-4 border-l-warning")}>
      <div className="flex items-start justify-between gap-3">
        <Link id={titleId} href={`/admin/deliveries/${d.id}`} className="font-mono text-mono font-semibold no-underline after:absolute after:inset-0 after:rounded-lg hover:underline">
          {d.order.number}
        </Link>
        {waiting ? (
          <span className={cn("text-sm whitespace-nowrap tabular-nums", late ? "font-medium text-warning-ink" : "text-muted")}>{paidAgo(d.order.paidAt, now)}</span>
        ) : (
          <Badge tone={badge.tone}>{badge.label}</Badge>
        )}
      </div>
      <p className="text-sm break-words">{[d.order.shopName, d.order.slotLabel, d.order.eventName].filter(Boolean).join(" · ")}</p>
      {d.dropoffBarangay && <p className="text-sm text-muted break-words">To {d.dropoffBarangay}</p>}
      {!waiting && d.riderName && <p className="text-sm break-words">Rider {d.riderName}</p>}
      {waiting && d.lastError && <p className="text-sm font-medium break-words text-warning-ink">{d.provider === "staff_maxim" ? `Sent back: ${d.lastError}` : d.lastError}</p>}
      {tag && (
        <Badge dot={false} className="mt-auto self-start">
          {tag}
        </Badge>
      )}
    </article>
  )
}
