"use client"

import { formatPeso, orderDeclineReasonLabels, type VendorOrder } from "@creavent/shared"
import { ArrowLeftIcon, PhoneIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { KeyValue } from "@/components/ui/key-value"
import { api } from "@/lib/api"
import { orderBadge } from "@/lib/order-labels"
import { clockTime, formatLeft, useServerNow } from "@/lib/server-clock"
import { cn } from "@/lib/utils"
import { sharedRiderLine, vendorNextStep } from "./inbox"
import { useLiveOrders } from "./live"
import { OrderItems, recipientLine } from "./order-items"
import { CancelSheet, HandOverSheet } from "./reason-sheet"

const historyLabels: Partial<Record<VendorOrder["status"], string>> = {
  placed: "Placed",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Missed",
  canceled: "Canceled",
  paid: "Paid",
  payment_expired: "Not paid in time",
  completed: "Delivered",
  failed: "Not delivered",
}

// "+639000000003" as people write it: "0900 000 0003".
export function localPhone(phone: string) {
  const d = phone.replace(/^\+63/, "0")
  return d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}` : phone
}

// /vendor/orders/[id] (docs/event-shop/02-flows-and-pages.md P6, §3.2): the
// answer, the customer to call about a problem, cancel before payment with a
// reason, the money and the history.
export function VendorOrderPage({ id }: { id: string }) {
  const live = useLiveOrders()
  const queryClient = useQueryClient()
  const key = ["vendor", "orders", id]
  const { data, isError } = useQuery({
    queryKey: key,
    staleTime: 0,
    // Paid: until the rider has it (02 P6, P8).
    refetchInterval: (q) => (q.state.data && ["placed", "accepted", "paid"].includes(q.state.data.status) ? 5000 : false),
    queryFn: async () => {
      const { data, response } = await api.GET("/api/vendor/orders/{id}", { params: { path: { id } } })
      if (!data) throw new Error(`GET /api/vendor/orders/${id} failed with ${response.status}`)
      return { ...data, receivedAt: Date.now() }
    },
  })
  const now = useServerNow(data?.serverTime, data?.receivedAt)
  const [canceling, setCanceling] = React.useState(false)
  const [failing, setFailing] = React.useState(false)

  if (isError && !data) return <Alert tone="danger">We couldn&apos;t load this order. Refresh to try again.</Alert>
  if (!data) return <p role="status" className="text-sm text-muted">Loading…</p>
  const o = data
  const badge = orderBadge(o, "vendor")
  const left = Date.parse(o.acceptBy) - now
  const next = vendorNextStep(o, now)
  const held = live?.heldId === o.id
  const rider = o.status === "paid" && (o.delivery?.status === "rider_assigned" || o.delivery?.status === "picked_up") ? o.delivery : null

  async function cancel(reason: string) {
    const res = await api.POST("/api/vendor/orders/{id}/cancel", { params: { path: { id } }, body: { reason } })
    if (!res.data) return saveError(res.error).message
    queryClient.setQueryData(key, { ...res.data, receivedAt: Date.now() })
    void queryClient.invalidateQueries({ queryKey: ["vendor", "orders", "open"] })
    setCanceling(false)
    toast.success(`${o.number} canceled. The customer is emailed.`)
    return null
  }

  async function cannotHandOver(reason: string) {
    const res = await api.POST("/api/vendor/orders/{id}/cannot-hand-over", { params: { path: { id } }, body: { reason } })
    if (!res.data) return saveError(res.error).message
    queryClient.setQueryData(key, { ...res.data, receivedAt: Date.now() })
    void queryClient.invalidateQueries({ queryKey: ["vendor", "orders", "open"] })
    setFailing(false)
    toast.success(`${o.number} closed. The buyer is emailed and refunded.`)
    return null
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/vendor/orders" className="inline-flex min-h-11 items-center gap-2 self-start text-label text-muted no-underline hover:text-ink">
        <ArrowLeftIcon aria-hidden="true" className="size-5" />
        Orders
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-h1">{o.number}</h1>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>

      <div className="flex flex-col gap-6 @min-[44rem]:grid @min-[44rem]:grid-cols-[minmax(0,1fr)_300px] @min-[44rem]:items-start">
        <div className="flex flex-col gap-6">
          <section aria-label="Status" className={cn("flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-5", o.status === "placed" && "border-l-4 border-l-warning")}>
            <p className="text-sm text-muted">
              {o.event.name} · <span className="font-mono">{o.slotLabel}</span> · placed {clockTime(o.placedAt)}
            </p>
            {o.status === "placed" &&
              (left > 0 ? (
                <p role="timer" className={cn("text-h2 tabular-nums", left < 3 * 60_000 && "text-warning-ink")}>
                  Answer in {formatLeft(left)}
                </p>
              ) : (
                <p className="text-h3">Time&apos;s up for this order.</p>
              ))}
            {next && <p className="text-h3">{next}</p>}
            {sharedRiderLine(o) && <p className="text-body">{sharedRiderLine(o)}</p>}
            {o.status === "declined" && (
              <p className="text-body">
                You declined it: {orderDeclineReasonLabels[o.declineReason!]}.{o.declineNote && ` Note: ${o.declineNote}`}
              </p>
            )}
            {o.status === "placed" && left > 0 && !held && (
              <div className="flex gap-3">
                <Button className="h-12 flex-[2]" onClick={() => live?.accept(o)}>
                  Accept
                </Button>
                <Button variant="secondary" className="h-12 flex-1" onClick={() => live?.decline(o)}>
                  Decline
                </Button>
              </div>
            )}
          </section>

          <section aria-label="Items" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
            <h2 className="text-h3">Items</h2>
            <OrderItems items={o.items} prices />
          </section>

          {rider && (
            <section aria-label="Rider" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
              <h2 className="text-h3">Rider</h2>
              <p className="text-body break-words">{[rider.riderName, rider.vehiclePlate].filter(Boolean).join(" · ")}</p>
              {rider.riderPhone && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-body tabular-nums">{localPhone(rider.riderPhone)}</span>
                  <Button asChild variant="secondary">
                    <a href={`tel:${rider.riderPhone}`}>
                      <PhoneIcon aria-hidden="true" />
                      Call rider
                    </a>
                  </Button>
                </div>
              )}
            </section>
          )}

          {o.recipientPhone && (
            <section aria-label="Customer" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
              <h2 className="text-h3">Customer</h2>
              <p className="text-body">{recipientLine(o, ", ")}</p>
              <p className="text-sm text-muted">Call only about a problem with this order.</p>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-body tabular-nums">{localPhone(o.recipientPhone)}</span>
                <Button asChild variant="secondary">
                  <a href={`tel:${o.recipientPhone}`}>
                    <PhoneIcon aria-hidden="true" />
                    Call {o.recipientFirstName ?? "the customer"}
                  </a>
                </Button>
              </div>
            </section>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <section aria-labelledby={`${id}-money`} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
            <h2 id={`${id}-money`} className="text-h3">
              Money
            </h2>
            <KeyValue
              className="grid-cols-[1fr_auto] md:grid-cols-[1fr_auto] [&_dd]:mb-0 [&_dd]:text-right [&_dd]:tabular-nums"
              items={[
                { key: "Goods", value: formatPeso(o.subtotal) },
                { key: `Creavent fee (${Math.round(o.commissionRate * 100)}%)`, value: formatPeso(o.commissionAmount) },
                { key: "You'd receive", value: formatPeso(o.vendorAmount) },
              ]}
            />
            <p className="text-help text-muted">Test mode. Nothing is paid out.</p>
          </section>
          <section aria-label="History" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
            <h2 className="text-h3">History</h2>
            <ol className="flex flex-col gap-2 text-sm">
              {o.history.map((h) => (
                <li key={h.status} className="flex justify-between gap-3">
                  <span>{historyLabels[h.status] ?? h.status}</span>
                  <span className="text-muted tabular-nums">{clockTime(h.at)}</span>
                </li>
              ))}
            </ol>
          </section>
          {(o.status === "placed" || o.status === "accepted") && (
            <Button variant="danger-ghost" className="self-start" onClick={() => setCanceling(true)}>
              Cancel order
            </Button>
          )}
          {o.canFailHandover && (
            <Button variant="danger-ghost" className="self-start" onClick={() => setFailing(true)}>
              Can&apos;t hand it over
            </Button>
          )}
        </div>
      </div>
      <CancelSheet number={o.number} open={canceling} onOpenChange={setCanceling} onSubmit={cancel} />
      <HandOverSheet number={o.number} subtotal={formatPeso(o.subtotal)} open={failing} onOpenChange={setFailing} onSubmit={cannotHandOver} />
    </div>
  )
}
