"use client"

import { formatPeso, orderDeclineReasonForConsumer, paymentMethodLabel, type ConsumerBoothOrder, type ConsumerOrder } from "@creavent/shared"
import { PhoneIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { OrderItems } from "@/components/vendor-orders/order-items"
import { playChime, turnOnSound, useSoundOn } from "@/components/vendor-orders/sound"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Container } from "@/components/ui/container"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { KeyValue } from "@/components/ui/key-value"
import { Step, Steps } from "@/components/ui/steps"
import { api } from "@/lib/api"
import { formatDeadline } from "@/lib/event-format"
import { boothPath, marketPath } from "@/lib/market"
import { consumerBadge, deliveryProblem, paymentBadge } from "@/lib/order-labels"
import { usePublicConfig } from "@/lib/queries"
import { clockTime, formatLeft, useServerNow } from "@/lib/server-clock"
import { cn } from "@/lib/utils"

// Refreshed every 10 seconds until it ends: waiting, paying, and while its delivery is under way (02 P8).
const LIVE = new Set(["waiting", "awaiting_payment", "paid"])
const UNREACHABLE = { message: "We couldn't reach Creavent. Check your connection and try again." }
type Panel = { headline: string; detail?: React.ReactNode; back?: boolean }

// Where an accepted order's payment stands (02 §3.5, 03 §2.3):
// - pay: Pay works (and the one extension in the last minute)
// - checking: back from Maya's page, asking Maya for the result
// - confirming: pay_by passed, or Maya is still authenticating: the items stay held, no Pay
// - failed: the last checkout ended without payment; Try again until pay_by
export type PayStage = "pay" | "checking" | "confirming" | "failed"
export function payStage(o: ConsumerOrder, now: number, returning: boolean): PayStage | null {
  if (o.status !== "awaiting_payment" || !o.payBy) return null
  if (Date.parse(o.payBy) <= now || o.payment?.inProgress) return "confirming"
  if (o.payment?.status === "failed") return "failed"
  return returning ? "checking" : "pay"
}

// The one booth of a one-booth order, whose copy reads as before (02 §3.5); null with several (05 §7.2).
const only = (o: ConsumerOrder) => (o.booths.length === 1 ? o.booths[0]! : null)
// "Lola's Ukay", or "the booths".
const shopOf = (o: ConsumerOrder) => only(o)?.shopName ?? "the booths"
const OUT = new Set(["declined", "expired", "canceled", "failed"])

// "Juan D. · ABC 1234": a courier on foot or on a bicycle has no plate.
const riderLine = (d: NonNullable<ConsumerOrder["delivery"]>) => [d.riderName, d.vehiclePlate].filter(Boolean).join(" · ")
// Where the rider is: shown with the rider card and Call rider (02 P8).
const withRider = (o: ConsumerOrder) => o.status === "paid" && !deliveryProblem(o) && (o.delivery?.status === "rider_assigned" || o.delivery?.status === "picked_up")

// "Paid ₱1,330 · Maya Wallet (test) · Sat, Dec 19 · 7:09 PM" (02 P7).
export function receiptLine(o: ConsumerOrder) {
  const p = o.payment
  return p?.paidAt ? `Paid ${formatPeso(p.amount)} · ${paymentMethodLabel(p.method)} (test) · ${formatDeadline(p.paidAt)}` : null
}

// The status panel's copy, from 02 §3.5.
export function orderPanel(o: ConsumerOrder, stage: PayStage | null = null, slow = false): Panel {
  const one = only(o)
  const shop = shopOf(o)
  // A payment Maya confirmed after the order ended is a late payment: staff record a refund (00 §4).
  const nothing = o.payment?.status === "paid" && o.status !== "paid" ? "Your test payment arrived after this order ended. We'll record a refund. No real money moved." : "Nothing was charged."
  const payBy = o.payBy ? clockTime(o.payBy) : ""
  switch (o.status) {
    case "waiting":
      if (!one) return { headline: `Waiting for ${o.booths.length} booths`, detail: `Booths have until ${clockTime(o.acceptBy)} to answer. You can pay as soon as they all have.` }
      return { headline: `Waiting for ${shop}`, detail: `Keep this page open. When ${shop} accepts, we play a sound.` }
    case "awaiting_payment": {
      if (stage === "checking") return { headline: "Checking your payment…", detail: slow ? "This is taking longer than usual. We'll email you when it's confirmed." : undefined }
      if (stage === "confirming") return { headline: "Confirming payment…", detail: "Your items are still held. We'll update this page when Maya confirms." }
      if (stage === "failed") return { headline: "Your payment didn't go through", detail: `Nothing was charged. You can try again until ${payBy}.` }
      const accepted = o.booths.filter((b) => b.status === "accepted").length
      const headline = one ? `${shop} accepted your order` : accepted === o.booths.length ? `All ${accepted} booths accepted` : `${accepted} of ${o.booths.length} booths accepted`
      return { headline, detail: `Pay ${formatPeso(o.total)} by ${payBy} to confirm it.` }
    }
    case "paid": {
      const d = o.delivery
      if (deliveryProblem(o)) return { headline: "Delivery problem. We're on it.", detail: "We'll update this page and email you." }
      if (d && withRider(o)) return d.status === "picked_up" ? { headline: "On the way to you", detail: riderLine(d) } : { headline: `Your rider: ${riderLine(d)}`, detail: `Going to ${shop} to pick up your order.` }
      return { headline: "Paid. We're booking a rider.", detail: receiptLine(o) }
    }
    case "completed":
      return { headline: o.delivery?.deliveredAt ? `Delivered at ${clockTime(o.delivery.deliveredAt)}` : "Delivered" }
    case "failed":
      return {
        headline: "We couldn't deliver this order",
        detail: (
          <>
            {o.failReason && <span className="block">{o.failReason}</span>}
            <span className="block">Everything you paid will be refunded. This was a test payment, so no money moved.</span>
          </>
        ),
      }
    case "payment_expired":
      return { headline: "Time to pay ran out", detail: `${nothing} ${one ? `${shop} has` : "The booths have"} been told.`, back: true }
    case "unfulfilled":
      if (!one) return { headline: "None of the booths could take this order", detail: nothing, back: true }
      if (one.status === "expired") return { headline: `${shop} didn't answer in time`, detail: nothing, back: true }
      return {
        headline: `${shop} can't take this order`,
        detail: (
          <>
            {one.declineReason && orderDeclineReasonForConsumer[one.declineReason] && <span className="block">{orderDeclineReasonForConsumer[one.declineReason]}</span>}
            {one.declineNote && <span className="block">{`Note from ${shop}: ${one.declineNote}`}</span>}
            <span className="block">{nothing}</span>
          </>
        ),
        back: true,
      }
    case "canceled":
      if (o.canceledBy === "consumer") return { headline: "You canceled this order", detail: nothing }
      if (o.canceledBy === "vendor" && one)
        return {
          headline: `${shop} canceled this order`,
          detail: (
            <>
              {o.cancelReason && <span className="block">{o.cancelReason}</span>}
              <span className="block">{nothing}</span>
            </>
          ),
          back: true,
        }
      return {
        headline: "This order was canceled",
        detail: (
          <>
            {o.cancelReason && <span className="block">{o.cancelReason}</span>}
            <span className="block">{nothing}</span>
          </>
        ),
      }
    default:
      return { headline: consumerBadge(o).label }
  }
}

// A paid order's phase follows its delivery, so each step is announced and crossfades the panel.
const phaseOf = (o: ConsumerOrder) => (o.status === "paid" ? `paid/${deliveryProblem(o) ? "problem" : (o.delivery?.status ?? "")}` : o.status)

// What the page's one status region says when something changes (02 §3.6): each status, a payment that
// didn't go through, and 3 and 1 minutes left to pay.
function cueOf(o: ConsumerOrder, stage: PayStage | null, now: number) {
  const left = o.payBy ? Date.parse(o.payBy) - now : 0
  const warn = stage === "pay" || stage === "failed" ? (left <= 60_000 ? "1" : left <= 180_000 ? "3" : "") : ""
  return `${phaseOf(o)}:${stage === "failed" ? "failed" : ""}:${warn}`
}
function announce(o: ConsumerOrder, cue: string) {
  const [status, failed, warn] = cue.split(":")
  const payBy = o.payBy ? clockTime(o.payBy) : ""
  if (warn === "1") return `1 minute left to pay for ${o.number}.${!o.payExtendedAt && o.payExtensionMinutes > 0 ? ` You can add ${o.payExtensionMinutes} minutes once.` : ""}`
  if (warn === "3") return `3 minutes left to pay for ${o.number}.`
  if (failed) return `Your payment didn't go through. You can try again until ${payBy}.`
  if (status === "awaiting_payment") return `${only(o) ? `${shopOf(o)} accepted your order` : "Payment is open"}. Pay by ${payBy}.`
  if (status === "paid/rider_assigned" && o.delivery?.riderName) return `Your rider is ${o.delivery.riderName}, going to ${shopOf(o)} to pick up your order.`
  return `${o.number}: ${consumerBadge(o).label}`
}

const steps = ["Placed", "Accepted", "Paid", "Rider assigned", "On the way", "Delivered"]
// The step that is now; every step is done once delivered.
function reachedStep(o: ConsumerOrder) {
  if (o.status === "completed") return steps.length
  if (o.status === "paid" && withRider(o)) return o.delivery?.status === "picked_up" ? 4 : 3
  return { waiting: 0, awaiting_payment: 1, paid: 2 }[o.status as string] ?? 0
}

// /orders/[id] (docs/event-shop/02-flows-and-pages.md §3.2, §3.5, §3.6, P7). It
// refreshes every 10 seconds while the order is open; a change crossfades the
// panel and is announced once in the page's one status region.
export function OrderPage({ id }: { id: string }) {
  const queryClient = useQueryClient()
  const key = ["orders", id]
  const { data: o, isError } = useQuery({
    queryKey: key,
    staleTime: 0,
    refetchIntervalInBackground: false,
    refetchInterval: (q) => (q.state.data && LIVE.has(q.state.data.status) ? 10_000 : false),
    queryFn: async () => {
      const { data, response } = await api.GET("/api/orders/{id}", { params: { path: { id } } })
      if (!data) throw new Error(`GET /api/orders/${id} failed with ${response.status}`)
      return { ...data, receivedAt: Date.now() }
    },
  })
  const now = useServerNow(o?.serverTime, o?.receivedAt)
  const sound = useSoundOn()
  const { data: config } = usePublicConfig()
  const [announcement, setAnnouncement] = React.useState("")
  const [changed, setChanged] = React.useState(false)
  const [seen, setSeen] = React.useState<string | null>(null)
  const [confirming, setConfirming] = React.useState(false)
  const [canceling, setCanceling] = React.useState(false)
  const [paying, setPaying] = React.useState(false)
  const [extending, setExtending] = React.useState(false)
  // Back from Maya's page (?payment=success|failure|cancel): ask Maya for 2 minutes (03 §2.4.6).
  const [returning, setReturning] = React.useState(false)
  const [slow, setSlow] = React.useState(false)
  const last = React.useRef<string | null>(null)

  // Read after mount, and dropped from the address so a reload doesn't check again. Dropped in the timeout,
  // so an effect that runs twice (React's development check) still sees it.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has("payment")) return
    const start = setTimeout(() => {
      params.delete("payment")
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`)
      setReturning(true)
    }, 0)
    const longer = setTimeout(() => setSlow(true), 60_000)
    const stop = setTimeout(() => setReturning(false), 120_000)
    return () => [start, longer, stop].forEach(clearTimeout)
  }, [])

  const stage = o ? payStage(o, now, returning) : null
  const checking = stage === "checking"
  React.useEffect(() => {
    if (!checking) return
    const check = () =>
      api
        .POST("/api/orders/{id}/payment/check", { params: { path: { id } } })
        .then((res) => res.data && queryClient.setQueryData(key, { ...res.data, receivedAt: Date.now() }))
        .catch(() => undefined)
    void check()
    const t = setInterval(check, 5000)
    return () => clearInterval(t)
    // key is a new array each render; id is what it holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking, id, queryClient])

  // A change a refresh brings is announced once (02 §3.6), worked out while rendering.
  const cue = o ? cueOf(o, stage, now) : null
  if (o && cue && cue !== seen) {
    if (seen) {
      // The panel crossfades for a new status or a payment that didn't go through, not for a time warning.
      if (seen.split(":").slice(0, 2).join() !== cue.split(":").slice(0, 2).join()) setChanged(true)
      setAnnouncement(announce(o, cue))
    }
    setSeen(cue)
  }
  // And the accepted chime plays once (02 P7).
  const status = o?.status
  React.useEffect(() => {
    if (last.current && last.current !== status && status === "awaiting_payment") playChime("accepted")
    last.current = status ?? null
  }, [status])
  // A tab in the background shows that it's time to pay (02 P7).
  const payTitle = o?.canPay ? `(1) Pay for ${o.number} · Creavent` : null
  React.useEffect(() => {
    if (!payTitle) return
    const before = document.title
    document.title = payTitle
    return () => {
      document.title = before
    }
  }, [payTitle])

  if (isError && !o) return <Alert tone="danger">We couldn&apos;t load this order. Refresh to try again.</Alert>
  if (!o) return <p role="status" className="p-8 text-sm text-muted">Loading…</p>
  const panel = orderPanel(o, stage, slow)
  const badge = consumerBadge(o)
  const one = only(o)
  const left = Date.parse(o.acceptBy) - now
  const payLeft = o.payBy ? Date.parse(o.payBy) - now : 0
  const ended = !LIVE.has(o.status) && o.status !== "completed"
  const back = one ? (one.slug ? { href: boothPath(o.event.slug, one.slug), label: `Back to ${one.shopName}` } : null) : { href: marketPath(o.event.slug), label: "Back to the market" }
  const payable = (stage === "pay" || stage === "failed") && o.canPay
  const canExtend = payable && payLeft <= 60_000 && !o.payExtendedAt && o.payExtensionMinutes > 0
  const reached = reachedStep(o)
  const payment = o.payment ? paymentBadge[o.payment.status] : null

  async function cancel() {
    setCanceling(true)
    const res = await api.POST("/api/orders/{id}/cancel", { params: { path: { id } } }).catch(() => ({ data: undefined, error: UNREACHABLE }))
    setCanceling(false)
    setConfirming(false)
    if (!res.data) {
      void queryClient.invalidateQueries({ queryKey: key })
      return toast.error(saveError(res.error).message)
    }
    queryClient.setQueryData(key, { ...res.data, receivedAt: Date.now() })
  }

  // Maya's hosted page, in this tab (03 §2.3). The button stays busy while the browser leaves.
  async function pay() {
    setPaying(true)
    const res = await api.POST("/api/orders/{id}/pay", { params: { path: { id } } }).catch(() => ({ data: undefined, error: UNREACHABLE }))
    if (res.data) return window.location.assign(res.data.checkoutUrl)
    setPaying(false)
    toast.error(saveError(res.error).message)
    void queryClient.invalidateQueries({ queryKey: key })
  }

  async function extend() {
    setExtending(true)
    const res = await api.POST("/api/orders/{id}/extend-payment", { params: { path: { id } } }).catch(() => ({ data: undefined, error: UNREACHABLE }))
    setExtending(false)
    if (!res.data) {
      void queryClient.invalidateQueries({ queryKey: key })
      return toast.error(saveError(res.error).message)
    }
    queryClient.setQueryData(key, { ...res.data, receivedAt: Date.now() })
  }

  return (
    <Container className="flex flex-col gap-6 py-4 md:py-8">
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div className="flex flex-col gap-2">
        <Link href="/orders" className="-ml-1 inline-flex min-h-11 items-center self-start px-1 text-label text-muted no-underline hover:text-ink">
          Your orders
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <p className="font-mono text-mono">{o.number}</p>
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </div>
      </div>

      <div className="flex flex-col gap-6 md:grid md:grid-cols-[minmax(0,1fr)_360px] md:items-start md:gap-8">
        <div className="flex flex-col gap-6">
          <section
            key={`${phaseOf(o)}-${stage}`}
            aria-labelledby="panel-h"
            className={cn("flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-6", changed && "animate-[cv-fade_200ms_var(--ease-out)]!")}
          >
            <h1 id="panel-h" className="text-h2 break-words">
              {panel.headline}
            </h1>
            {panel.detail && <p className="text-body break-words">{panel.detail}</p>}
            {withRider(o) && o.delivery?.riderPhone && (
              <Button asChild variant="secondary" className="self-start">
                <a href={`tel:${o.delivery.riderPhone}`}>
                  <PhoneIcon aria-hidden="true" />
                  Call rider
                </a>
              </Button>
            )}
            {o.status === "waiting" && (
              <p role="timer" className={cn("text-h3 tabular-nums", left < 60_000 && "text-warning-ink")}>
                {left > 0 ? `Answer by ${clockTime(o.acceptBy)} · ${formatLeft(left)} left` : `Answer by ${clockTime(o.acceptBy)}`}
              </p>
            )}
            {o.status === "waiting" && !sound && (
              <Button variant="secondary" className="self-start" onClick={() => void turnOnSound().then(() => playChime("accepted"))}>
                Turn on sound
              </Button>
            )}
            {payable && o.payBy && (
              <>
                {o.payExtendedAt && <p className="text-sm">You added {o.payExtensionMinutes} minutes. You can&apos;t add more.</p>}
                {/* Plain: no urging colours, no pulsing (00 §4, payment window). */}
                <div className="flex flex-col gap-1">
                  <p role="timer" className="text-h3 tabular-nums">
                    {formatLeft(payLeft)} left
                  </p>
                  <p className="text-sm text-muted">{`Items go back to the ${one ? "booth" : "booths"} at ${clockTime(o.payBy)}.`}</p>
                </div>
                {canExtend && (
                  <div className="flex flex-col gap-2 rounded-md bg-sunken p-3 min-[400px]:flex-row min-[400px]:items-center min-[400px]:justify-between">
                    <p className="text-sm">Need {o.payExtensionMinutes} more minutes?</p>
                    <Button variant="secondary" disabled={extending} onClick={extend}>
                      Add {o.payExtensionMinutes} minutes
                    </Button>
                  </div>
                )}
                <Alert tone="warning" role="note">
                  Test mode: no real money moves. Pay with Maya&apos;s test cards or test wallet. Never scan a payment QR code with a real banking app, and don&apos;t use Google Pay with a real card.
                </Alert>
                <Button variant="brand" block className="h-12 md:w-auto md:self-start md:px-8" disabled={paying} onClick={pay}>
                  {paying ? "Opening Maya…" : stage === "failed" ? "Try again" : `Pay ${formatPeso(o.total)}`}
                </Button>
              </>
            )}
            {panel.back && back && (
              <Button asChild variant="secondary" className="self-start h-auto min-h-11 max-w-full py-2 text-center whitespace-normal">
                <Link href={back.href}>{back.label}</Link>
              </Button>
            )}
            {o.canCancel && stage !== "checking" && stage !== "confirming" && (
              <Button variant="danger-ghost" className="self-start" onClick={() => setConfirming(true)}>
                Cancel order
              </Button>
            )}
          </section>

          {!ended && (
            <Steps aria-label="Progress" className="rounded-lg border border-border bg-surface p-4 md:p-6">
              {steps.map((s, i) => (
                <Step
                  key={s}
                  title={s}
                  state={i < reached ? "done" : i === reached ? "now" : "todo"}
                  className={cn(changed && i === reached - 1 && "[&_svg]:animate-[cv-check_200ms_var(--ease-out)]")}
                />
              ))}
            </Steps>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <section aria-labelledby="items-h" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-5">
            <h2 id="items-h" className="text-h3">
              Your order
            </h2>
            {o.booths.map((b) => (
              <BoothItems key={b.id} booth={b} several={!one} />
            ))}
            <KeyValue
              className="grid-cols-[1fr_auto] border-t border-border pt-3 md:grid-cols-[1fr_auto] [&_dd]:mb-0 [&_dd]:text-right [&_dd]:tabular-nums"
              items={[
                { key: "Items", value: formatPeso(o.subtotal) },
                { key: `Delivery · ${o.deliveryDistanceKm} km`, value: formatPeso(o.deliveryFee) },
                { key: <span className="font-semibold text-ink">Total</span>, value: <span className="font-semibold">{formatPeso(o.total)}</span> },
                { key: "Payment", value: payment && (!ended || o.payment?.status === "paid") ? <Badge tone={payment.tone}>{payment.label}</Badge> : ended ? "Nothing was charged" : <Badge tone="warning">Not paid yet</Badge> },
                ...(o.refunds.due > 0 ? [{ key: "Refund", value: `${formatPeso(o.refunds.due)} due` }] : []),
                ...(o.refunds.refunded > 0 ? [{ key: "Refunded (test)", value: formatPeso(o.refunds.refunded) }] : []),
              ]}
            />
            <p className="text-help text-muted">Test mode. No real money moves.</p>
          </section>
          {o.dropoff && (
            <section aria-labelledby="to-h" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 text-sm md:p-5">
              <h2 id="to-h" className="text-h3">
                Deliver to
              </h2>
              <p className="flex flex-col break-words">
                {[o.dropoff.recipientName, o.dropoff.addressLine, o.dropoff.landmark, `${o.dropoff.barangay}, ${o.dropoff.city}`].map((l) => (
                  <span key={l}>{l}</span>
                ))}
              </p>
            </section>
          )}
          <section aria-labelledby="from-h" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 text-sm md:p-5">
            <h2 id="from-h" className="text-h3">
              From
            </h2>
            <p className="break-words">{one ? `${one.shopName} · ${one.slotLabel} · ${o.event.name}` : `${o.booths.length} booths · ${o.event.name}`}</p>
            <p className="text-muted">{`${one ? `${one.shopName} sees` : "Each booth sees"} your first name, barangay, city and mobile number so they can prepare your order and contact you about it.`}</p>
          </section>
          {config && <p className="text-sm text-muted">{`Something wrong? Email us at ${config.supportEmail} with ${o.number}.`}</p>}
        </div>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{`Cancel ${o.number}?`}</DialogTitle>
          <DialogDescription>{one ? `${one.shopName} will be told.` : "The booths will be told."}</DialogDescription>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep order
            </Button>
            <Button variant="danger" disabled={canceling} onClick={cancel}>
              Cancel order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Container>
  )
}

// Where one booth stands in an order from several (05 §7.2). A booth that left it is struck through.
function boothLine(b: ConsumerBoothOrder) {
  switch (b.status) {
    case "placed":
      return "Waiting"
    case "accepted":
      return "Accepted"
    case "declined": {
      const reason = b.declineReason && orderDeclineReasonForConsumer[b.declineReason]
      return reason ? `Declined: ${reason}` : "Declined"
    }
    case "expired":
      return "Didn't answer in time"
    case "canceled":
      return b.cancelReason ? `Canceled: ${b.cancelReason}` : "Canceled"
    case "failed":
      return `${b.shopName} couldn't hand over your items.${b.refund ? ` ${formatPeso(b.refund.amount)} ${b.refund.status === "refunded" ? "was refunded (test)" : "will be refunded"}.` : ""}`
    default:
      return null
  }
}

function BoothItems({ booth: b, several }: { booth: ConsumerBoothOrder; several: boolean }) {
  const line = several ? boothLine(b) : null
  const h = `booth-${b.id}`
  return (
    <section aria-labelledby={h} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={h} className="text-label font-semibold break-words">
          {b.shopName}
        </h3>
        <span className="text-cap text-muted">{b.slotLabel}</span>
      </div>
      {line && <p className={cn("text-sm break-words", OUT.has(b.status) ? "text-danger-ink" : "text-muted")}>{line}</p>}
      {several && b.status === "declined" && b.declineNote && <p className="text-sm break-words text-muted">{`Note from ${b.shopName}: ${b.declineNote}`}</p>}
      <OrderItems items={b.items} prices struck={several && OUT.has(b.status)} />
    </section>
  )
}
