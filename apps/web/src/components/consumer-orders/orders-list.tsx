"use client"

import { formatDay, formatPeso, formatTime, manilaParts, type ConsumerOrder } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"

import { Alert } from "@/components/ui/alert"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Container } from "@/components/ui/container"
import { api } from "@/lib/api"
import { consumerBadge, deliveryProblem } from "@/lib/order-labels"
import { clockTime } from "@/lib/server-clock"
import { initialsOf } from "@/lib/shell-user"

// The one-line next step on a card (02 §3.2).
function nextStep(o: ConsumerOrder) {
  if (o.status === "waiting") return `Answer by ${clockTime(o.acceptBy)}`
  if (o.status === "awaiting_payment" && o.payBy) return `Pay by ${clockTime(o.payBy)}`
  if (o.status === "paid" && deliveryProblem(o)) return "We're on it"
  if (o.status === "paid" && o.delivery?.status === "rider_assigned") return `${o.delivery.riderName} is picking it up`
  if (o.status === "paid" && o.delivery?.status === "picked_up") return "Rider on the way"
  if (o.status === "paid") return "We're booking a rider"
  return null
}

// /orders: the consumer's orders, open ones first, then newest (02 §3.1, §3.2).
export function OrdersList() {
  const { data, isError } = useQuery({
    queryKey: ["orders"],
    staleTime: 0,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/orders")
      if (!data) throw new Error(`GET /api/orders failed with ${response.status}`)
      return data
    },
  })
  return (
    <Container className="flex max-w-[720px] flex-col gap-6 py-4 md:py-8">
      <h1 className="text-h1">Your orders</h1>
      {isError ? (
        <Alert tone="danger">We couldn&apos;t load your orders. Refresh to try again.</Alert>
      ) : !data ? (
        <p role="status" className="text-sm text-muted">
          Loading…
        </p>
      ) : data.orders.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border-strong p-6">
          <p className="text-body">No orders yet. Find a market to shop.</p>
          <Button asChild variant="secondary">
            <Link href="/">See upcoming events</Link>
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.orders.map((o) => (
            <li key={o.id}>
              <OrderCard order={o} />
            </li>
          ))}
        </ul>
      )}
    </Container>
  )
}

// "Lola's Ukay", "Lola's Ukay and Thrift Tita", "Lola's Ukay, Thrift Tita and 1 more" (05 §7.2).
function shopsLine(names: string[]) {
  if (names.length <= 2) return names.join(" and ")
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
}

function OrderCard({ order: o }: { order: ConsumerOrder }) {
  const placed = manilaParts(o.placedAt)
  const badge = consumerBadge(o)
  const next = nextStep(o)
  const first = o.booths[0]
  const shops = shopsLine(o.booths.map((b) => b.shopName))
  return (
    <article aria-label={`${o.number}, ${shops}`} className="relative flex gap-3 rounded-lg border border-border bg-surface p-4">
      <Avatar className="flex-none">
        {first?.avatarUrl && <AvatarImage src={first.avatarUrl} alt="" />}
        <AvatarFallback>{initialsOf(first?.shopName ?? "")}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-label font-semibold break-words">{shops}</p>
          <p className="flex-none text-label tabular-nums">{formatPeso(o.total)}</p>
        </div>
        <p className="truncate text-sm text-muted">
          {o.event.name}
          {o.booths.length > 1 && (
            <>
              {" · "}
              <span>{`${o.booths.length} booths`}</span>
            </>
          )}
        </p>
        <p className="text-cap text-muted">
          <Link href={`/orders/${o.id}`} className="font-mono text-mono text-ink no-underline after:absolute after:inset-0 after:rounded-lg hover:underline">
            {o.number}
          </Link>{" "}
          · {`${formatDay(placed.date)} · ${formatTime(placed.time)}`}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Badge tone={badge.tone}>{badge.label}</Badge>
          {next && <span className="text-sm">{next}</span>}
        </div>
      </div>
    </article>
  )
}
