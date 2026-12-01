"use client"

import { formatDay, formatPeso, formatTime, manilaParts, marketDayWindow, type OrderingStatus } from "@creavent/shared"

import { Badge } from "@/components/ui/badge"
import { useOrderingStatus } from "@/lib/ordering"
import { cn } from "@/lib/utils"

export type Pill = { open: boolean; badge: string; text: string | null; fee: string | null }

// The ordering banner's rows (docs/event-shop/02 P3) in a few words, for the
// home page and the market page header (B3c).
export function orderingPill(s: OrderingStatus, now: number): Pill {
  if (!s.enabled) return { open: false, badge: "Buy at the booths", text: null, fee: null }
  const w = marketDayWindow({ startsAt: s.startsAt, endsAt: s.endsAt }, new Date(now), s.cutoffMinutes)
  const clock = (d: Date) => formatTime(manilaParts(d).time)
  const fee = s.deliveryFeeFrom !== null ? `Delivery from ${formatPeso(s.deliveryFeeFrom)}` : "Delivery fee by address"
  if (w.open) return { open: true, badge: "Open now", text: `Orders until ${clock(w.closesAt)}`, fee }
  if (!w.nextOpensAt) return { open: false, badge: "Ordering has ended", text: null, fee: null }
  const day = w.reason === "before_opening" ? "today" : w.reason === "after_cutoff" ? "tomorrow" : formatDay(manilaParts(w.nextOpensAt).date)
  return { open: false, badge: "Closed now", text: `Orders open ${day}, ${clock(w.nextOpensAt)}`, fee }
}

// Read live, never from the cached page (00 §4). Its two lines on phones
// (one from 760 px) are kept while it loads, so nothing under it jumps.
export function MarketStatus({ slug, className }: { slug: string; className?: string }) {
  const { status, now } = useOrderingStatus(slug)
  if (!status) return <div aria-hidden="true" className={cn("h-12 md:h-6", className)} />
  const pill = orderingPill(status, now)
  return (
    <p className={cn("flex min-h-12 flex-wrap content-start items-center gap-x-3 gap-y-1 text-sm md:min-h-6", className)}>
      <Badge tone={pill.open ? "success" : "neutral"}>{pill.badge}</Badge>
      {pill.text && <span className="font-medium tabular-nums">{pill.text}</span>}
      {pill.fee && <span className="text-muted">{pill.fee}</span>}
    </p>
  )
}
