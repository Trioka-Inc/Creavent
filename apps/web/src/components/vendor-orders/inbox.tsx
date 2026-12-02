"use client"

import { formatPeso, type VendorOrder, type VendorOrders, type VendorProducts } from "@creavent/shared"
import { DeviceMobileIcon, PackageIcon, SpeakerHighIcon, SpeakerSlashIcon, WifiHighIcon, WifiSlashIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { productsKey, useProducts } from "@/components/products/queries"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { api } from "@/lib/api"
import { deliveryProblem, orderBadge } from "@/lib/order-labels"
import { clockTime, formatLeft, useServerNow } from "@/lib/server-clock"
import { cn } from "@/lib/utils"
import { useLiveOrders, type Inbox } from "./live"
import { OrderItems, recipientLine } from "./order-items"
import { sheetMotion } from "./reason-sheet"
import { playChime, turnOnSound, useSoundOn } from "./sound"

type Section = "new" | "progress" | "done"
const sectionOf = (o: VendorOrder): Section => (o.status === "placed" ? "new" : o.status === "accepted" || o.status === "paid" ? "progress" : "done")
// Cards move between sections only this long after a change and after the last touch (02 P6).
const SETTLE_MS = 10_000
const STALE_MS = 30_000

// /vendor/orders, the live inbox (docs/event-shop/02-flows-and-pages.md P6,
// §3.2). The provider polls it every 5 seconds; this page lays the orders out
// so a refresh never moves a card under the vendor's thumb.
export function OrdersInbox() {
  const live = useLiveOrders()
  const [view, setView] = React.useState<"open" | "done">("open")
  const [soldOutOpen, setSoldOutOpen] = React.useState(false)
  const inbox = live?.inbox
  const watch = live?.watchInbox
  React.useEffect(() => {
    watch?.(true)
    return () => watch?.(false)
  }, [watch])
  if (live?.isError && !inbox) return <Alert tone="danger">We couldn&apos;t load your orders. Refresh to try again.</Alert>
  if (!inbox) return <p role="status" className="text-sm text-muted">Loading…</p>

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-h1">Orders</h1>
          <Updated at={live.updatedAt} />
        </div>
        <Button variant="secondary" onClick={() => setSoldOutOpen(true)}>
          <PackageIcon aria-hidden="true" />
          Sold out today
        </Button>
      </div>
      <ReadinessStrip />
      <div role="group" aria-label="Show" className="flex gap-2">
        <Chip pressed={view === "open"} count={inbox.orders.length} onClick={() => setView("open")}>
          Open
        </Chip>
        <Chip pressed={view === "done"} onClick={() => setView("done")}>
          Done
        </Chip>
      </div>
      {view === "open" ? <OpenOrders inbox={inbox} /> : <DoneOrders />}
      <SoldOutSheet open={soldOutOpen} onOpenChange={setSoldOutOpen} inbox={inbox} />
    </div>
  )
}

// "Updated 7:02 PM", in the warning color as "Last updated" after 30 seconds without a refresh (02 §3.6).
function Updated({ at }: { at: number }) {
  const now = useServerNow(undefined, undefined, 5000)
  if (!at) return null
  const time = clockTime(new Date(at).toISOString())
  return now - at > STALE_MS ? <p className="text-sm text-warning-ink">Last updated {time}</p> : <p className="text-sm text-muted">Updated {time}</p>
}

// Sound, screen and connection in one line, each an icon and a word (02 P6, 03 §8.1).
function ReadinessStrip() {
  const live = useLiveOrders()!
  const sound = useSoundOn()
  const [asked, setAsked] = React.useState<"asking" | "no" | null>(null)
  const wake = live.wakeLock
  const switchId = React.useId()

  async function turnOn() {
    await turnOnSound()
    playChime("new")
    setAsked("asking")
  }

  return (
    <section aria-label="Order alerts" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:flex-row md:flex-wrap md:items-start md:gap-6">
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center gap-2 text-label">
          {sound ? <SpeakerHighIcon aria-hidden="true" className="size-5" /> : <SpeakerSlashIcon aria-hidden="true" className="size-5 text-warning-ink" />}
          {sound ? "Sound on" : "Sound off"}
        </span>
        {!sound && !asked && (
          <Button size="sm" className="h-11" onClick={turnOn}>
            Turn on sound
          </Button>
        )}
        {asked === "asking" && (
          <span className="flex items-center gap-2 text-sm">
            Did you hear it?
            <Button size="sm" variant="secondary" className="h-11" onClick={() => setAsked(null)}>
              Yes
            </Button>
            <Button size="sm" variant="secondary" className="h-11" onClick={() => setAsked("no")}>
              No
            </Button>
          </span>
        )}
        {asked === "no" && (
          <span className="flex flex-wrap items-center gap-2 text-sm text-warning-ink">
            Turn up the volume. On iPhone, also turn off silent mode.
            <Button size="sm" variant="secondary" className="h-11" onClick={turnOn}>
              Play again
            </Button>
          </span>
        )}
      </div>
      <div className="flex min-h-11 flex-col justify-center gap-1">
        <span className="flex items-center gap-3">
          <Switch id={switchId} checked={wake.wanted} onCheckedChange={wake.set} />
          <label htmlFor={switchId} className="flex items-center gap-2 text-label">
            <DeviceMobileIcon aria-hidden="true" className="size-5" />
            Keep screen on
          </label>
        </span>
        {wake.wanted &&
          (wake.held ? (
            <p className="text-help text-muted">
              <span className="text-ink">Screen stays on</span>. This uses more battery. Keep a charger or power bank at the booth.
            </p>
          ) : (
            <p className="text-help text-warning-ink">Screen may sleep. If your phone sleeps, you&apos;ll only get an email.</p>
          ))}
      </div>
      <span className="flex min-h-11 items-center gap-2 text-label">
        {live.offline ? <WifiSlashIcon aria-hidden="true" className="size-5 text-warning-ink" /> : <WifiHighIcon aria-hidden="true" className="size-5" />}
        {live.offline ? "Offline" : "Connected"}
      </span>
    </section>
  )
}

type Shown = { order: VendorOrder; section: Section; entering: boolean; leaving: boolean }

// New and In progress, one scrolling list with a heading each (02 P6).
function OpenOrders({ inbox }: { inbox: Inbox }) {
  const live = useLiveOrders()!
  const { data: products } = useProducts()
  const now = useServerNow(inbox.serverTime, inbox.receivedAt)
  const [shown, setShown] = React.useState<Map<string, Shown>>(() => new Map(inbox.orders.map((o) => [o.id, { order: o, section: sectionOf(o), entering: false, leaving: false }])))
  const shownRef = React.useRef(shown)
  React.useEffect(() => {
    shownRef.current = shown
  })
  const [announcement, setAnnouncement] = React.useState("")
  const settle = React.useRef({ changedAt: 0, touchedAt: 0 })

  // A refresh changes cards in place. A new card joins at once; a card whose
  // section changed, or that left the open list, waits (SETTLE_MS).
  React.useEffect(() => {
    const ids = new Set(inbox.orders.map((o) => o.id))
    const prev = shownRef.current
    const changed = inbox.orders.filter((o) => prev.has(o.id) && prev.get(o.id)!.order.status !== o.status)
    if (changed.length) {
      settle.current.changedAt = Date.now()
      setAnnouncement(changed.map((o) => `${o.number}: ${orderBadge(o, "vendor").label}`).join(". "))
    }
    setShown((cur) => {
      const next = new Map(cur)
      for (const o of inbox.orders) {
        const was = cur.get(o.id)
        next.set(o.id, was ? { ...was, order: o } : { order: o, section: sectionOf(o), entering: true, leaving: false })
      }
      return next
    })
    // An order gone from the open list ended: read why, and show it in place.
    for (const [id, s] of prev) {
      if (ids.has(id) || sectionOf(s.order) === "done") continue
      void api.GET("/api/vendor/orders/{id}", { params: { path: { id } } }).then(({ data }) => {
        if (!data) return
        settle.current.changedAt = Date.now()
        setAnnouncement(`${data.number}: ${orderBadge(data, "vendor").label}`)
        setShown((cur) => (cur.has(id) ? new Map(cur).set(id, { ...cur.get(id)!, order: data }) : cur))
      })
    }
  }, [inbox])

  React.useEffect(() => {
    const touched = () => (settle.current.touchedAt = Date.now())
    window.addEventListener("pointerdown", touched)
    const t = setInterval(() => {
      const quietSince = Math.max(settle.current.changedAt, settle.current.touchedAt)
      if (Date.now() - quietSince < SETTLE_MS) return
      const moving = [...shownRef.current.values()].filter((s) => !s.leaving && sectionOf(s.order) !== s.section).map((s) => s.order.id)
      if (!moving.length) return
      setShown((prev) => new Map([...prev].map(([id, s]) => [id, moving.includes(id) ? { ...s, leaving: true } : s])))
      // The card fades out with an 8 px shift (180 ms), then joins its new place.
      setTimeout(() => {
        setShown((cur) => {
          const after = new Map(cur)
          for (const id of moving) {
            const c = after.get(id)
            if (!c) continue
            if (sectionOf(c.order) === "done") after.delete(id)
            else after.set(id, { ...c, section: sectionOf(c.order), leaving: false, entering: true })
          }
          return after
        })
      }, 180)
    }, 1000)
    return () => {
      window.removeEventListener("pointerdown", touched)
      clearInterval(t)
    }
  }, [])

  const list = [...shown.values()]
  const byAcceptBy = (a: Shown, b: Shown) => Date.parse(a.order.acceptBy) - Date.parse(b.order.acceptBy)
  const fresh = list.filter((s) => s.section === "new").sort(byAcceptBy)
  const progress = list.filter((s) => s.section === "progress").sort(byAcceptBy)

  return (
    <div className="flex flex-col gap-6">
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {list.length === 0 ? (
        <Empty inbox={inbox} hasProducts={products ? products.products.length > 0 : true} />
      ) : (
        <>
          <OrderSection title="New" items={fresh} now={now} live={live} />
          <OrderSection title="In progress" items={progress} now={now} live={live} />
        </>
      )}
    </div>
  )
}

function Empty({ inbox, hasProducts }: { inbox: VendorOrders; hasProducts: boolean }) {
  if (!hasProducts) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border-strong p-6">
        <p className="text-body">Add products so customers can order from your booth.</p>
        <Button asChild>
          <Link href="/vendor/products/new">Add a product</Link>
        </Button>
      </div>
    )
  }
  const market = inbox.orderingNow[0]
  return (
    <p className="rounded-lg border border-dashed border-border-strong p-6 text-center text-body text-muted">
      {market ? `Ordering is open at ${market.eventName} until ${clockTime(market.closesAt)}. New orders show here.` : "No new orders."}
    </p>
  )
}

function OrderSection({ title, items, now, live }: { title: string; items: Shown[]; now: number; live: NonNullable<ReturnType<typeof useLiveOrders>> }) {
  const id = React.useId()
  if (!items.length && title !== "New") return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-h3">
        {title} <span className="text-muted tabular-nums">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted">No new orders.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((s) => (
            <li
              key={s.order.id}
              className={cn(
                s.entering && "animate-[cv-drop_200ms_var(--ease-out)] motion-reduce:animate-[cv-fade_200ms_var(--ease-out)]!",
                s.leaving && "animate-[cv-leave_180ms_var(--ease-out)_forwards] motion-reduce:animate-[cv-fade_180ms_var(--ease-out)_reverse_forwards]!"
              )}
            >
              <OrderCard order={s.order} now={now} held={live.heldId === s.order.id} onAccept={() => live.accept(s.order)} onDecline={() => live.decline(s.order)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// What a card says under its badge (02 P6, P10). It stays on the card, never a toast: a busy vendor reads it later.
export function vendorNextStep(o: VendorOrder, now: number) {
  // Other booths of the buyer's order are still answering (05 §7.3).
  if (o.status === "accepted" && o.waitingForOtherBooths) {
    return `Accepted. The buyer ordered from ${o.boothCount} booths. They can pay once all have answered, by ${clockTime(o.paymentOpensBy)} at the latest.`
  }
  if (o.status === "accepted" && o.payBy && Date.parse(o.payBy) > now) {
    return `Waiting for payment. Set the items aside until ${clockTime(o.payBy)}.${o.payExtendedAt ? " The customer added time." : ""}`
  }
  // pay_by passed: the grace, or a payment Maya is still confirming (00 §4).
  if (o.status === "accepted") return "Confirming payment. Keep the items aside."
  if (deliveryProblem(o)) return "Delivery problem. We're booking another rider."
  const rider = o.delivery?.riderName
  if (o.status === "paid" && o.delivery?.status === "rider_assigned") return `Rider coming: ${[rider, o.delivery.vehiclePlate].filter(Boolean).join(" · ")}. Hand the order to this rider.`
  if (o.status === "paid" && o.delivery?.status === "picked_up") return `Picked up by ${rider}`
  if (o.status === "paid") return "Paid. Get it ready. We're booking a rider."
  if (o.status === "failed") return o.failReason ? `Not delivered: ${o.failReason}` : "Not delivered"
  if (o.status === "payment_expired") return "Not paid in time. Put the items back."
  if (o.status === "expired") return "Missed. You didn't answer in time."
  if (o.status === "canceled" && o.canceledBy === "consumer") return o.history.some((h) => h.status === "accepted") ? "Canceled by the customer. Put the items back." : null
  if (o.status === "canceled" && o.cancelReason) return o.cancelReason
  return null
}

// A paid order whose rider also collects from other booths (05 §7.3).
export const sharedRiderLine = (o: VendorOrder) => (o.status === "paid" && o.boothCount > 1 ? `One rider collects from ${o.boothCount} booths.` : null)

export function OrderCard({ order: o, now, held = false, onAccept, onDecline }: { order: VendorOrder; now: number; held?: boolean; onAccept?: () => void; onDecline?: () => void }) {
  const titleId = React.useId()
  const left = Date.parse(o.acceptBy) - now
  const badge = orderBadge(o, "vendor")
  const answering = o.status === "placed" && !held
  const next = vendorNextStep(o, now)
  return (
    <article aria-labelledby={titleId} className={cn("relative flex flex-col gap-3 rounded-lg border border-border bg-surface p-4", o.status === "placed" && "border-l-4 border-l-warning")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link id={titleId} href={`/vendor/orders/${o.id}`} className="font-mono text-mono font-semibold no-underline after:absolute after:inset-0 after:rounded-lg hover:underline">
            {o.number}
          </Link>
          <Badge tone={badge.tone} className="self-start">
            {badge.label}
          </Badge>
        </div>
        {o.status === "placed" && (
          <p role="timer" className={cn("text-h3 tabular-nums", left < 3 * 60_000 && "text-warning-ink")}>
            {left > 0 ? formatLeft(left) : "0:00"}
          </p>
        )}
      </div>
      {/* Three lines, so five big orders still fit; the alert and the order page list them all. */}
      <OrderItems items={o.items.slice(0, 3)} />
      {o.items.length > 3 && <p className="text-sm text-muted">{`and ${o.items.length - 3} more ${o.items.length === 4 ? "item" : "items"}`}</p>}
      <div className="flex flex-col gap-0.5">
        <p className="text-label tabular-nums">{`Goods ${formatPeso(o.subtotal)}`}</p>
        <p className="text-sm text-muted">{recipientLine(o)}</p>
      </div>
      {next && <p className="text-sm font-medium">{next}</p>}
      {sharedRiderLine(o) && <p className="text-sm text-muted">{sharedRiderLine(o)}</p>}
      {answering && left > 0 && (
        <div className="relative z-10 flex gap-3">
          <Button className="h-12 flex-[2]" onClick={onAccept}>
            Accept
          </Button>
          <Button variant="secondary" className="h-12 flex-1" onClick={onDecline}>
            Decline
          </Button>
        </div>
      )}
      {o.status === "placed" && left <= 0 && <p className="text-sm text-muted">Time&apos;s up for this order.</p>}
    </article>
  )
}

function DoneOrders() {
  const { data, isError } = useQuery({
    queryKey: ["vendor", "orders", "done"],
    staleTime: 0,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/vendor/orders", { params: { query: { view: "done" } } })
      if (!data) throw new Error(`GET /api/vendor/orders failed with ${response.status}`)
      return data
    },
  })
  if (isError) return <Alert tone="danger">We couldn&apos;t load your orders. Refresh to try again.</Alert>
  if (!data) return <p className="text-sm text-muted">Loading…</p>
  if (!data.orders.length) return <p className="rounded-lg border border-dashed border-border-strong p-6 text-center text-body text-muted">No answered orders yet.</p>
  const now = Date.parse(data.serverTime)
  return (
    <ul className="flex flex-col gap-3">
      {data.orders.map((o) => (
        <li key={o.id}>
          <OrderCard order={o} now={now} />
        </li>
      ))}
    </ul>
  )
}

// Sold out today from the inbox (02 P6): the same switch as on Products, with
// the warning for a product a new order holds.
function SoldOutSheet({ open, onOpenChange, inbox }: { open: boolean; onOpenChange: (open: boolean) => void; inbox: Inbox }) {
  const { data } = useProducts()
  const listed = data?.products.filter((p) => p.isActive) ?? []
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className={sheetMotion}>
        <SheetHeader>
          <SheetTitle>Sold out today</SheetTitle>
          <SheetDescription>Customers can&apos;t order these until tomorrow.</SheetDescription>
        </SheetHeader>
        <ul className="flex flex-col divide-y divide-border overflow-y-auto px-4 pb-6 md:px-6">
          {listed.length === 0 && <li className="py-3 text-sm text-muted">No listed products.</li>}
          {listed.map((p) => (
            <SoldOutRow key={p.id} product={p} waiting={waitingFor(inbox, p.id)} disabled={Boolean(data?.suspended)} />
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  )
}

export function waitingFor(inbox: VendorOrders | undefined, productId: string) {
  return inbox?.orders.filter((o) => o.status === "placed" && o.items.some((i) => i.productId === productId)).length ?? 0
}

function SoldOutRow({ product: p, waiting, disabled }: { product: VendorProducts["products"][number]; waiting: number; disabled: boolean }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = React.useState(false)
  const id = React.useId()
  async function set(soldOut: boolean) {
    setBusy(true)
    const res = await api.PUT("/api/vendor/products/{id}/sold-out", { params: { path: { id: p.id } }, body: { soldOut } })
    setBusy(false)
    if (!res.data) return toast.error(saveError(res.error).message)
    const updated = res.data.product
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, products: old.products.map((x) => (x.id === updated.id ? updated : x)) })
    toast.success(soldOut ? `${p.name} is sold out until the end of today.` : `${p.name} can be ordered again.`)
  }
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <label htmlFor={id} className="min-w-0 flex-1 text-body break-words">
          {p.name}
        </label>
        <Switch id={id} checked={p.soldOut} disabled={disabled || busy} onCheckedChange={set} />
      </div>
      {p.soldOut && waiting > 0 && <SoldOutWarning name={p.name} count={waiting} />}
    </li>
  )
}

// Stays on the row until the order is answered: a toast would vanish before a busy vendor reads it (02 P2).
export function SoldOutWarning({ name, count }: { name: string; count: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-ink">
      <span>
        {count === 1 ? "1 new order has" : `${count} new orders have`} {name}. Answer {count === 1 ? "it" : "them"} in Orders.
      </span>
      <Link href="/vendor/orders" className="font-medium text-warning-ink underline">
        Open orders
      </Link>
    </div>
  )
}

// New orders in the dashboard's Needs your action (02 §3.3): "New order
// ORD-0042 · answer in 3:12", with the countdown from the server's time.
export function NewOrderRows() {
  const inbox = useLiveOrders()?.inbox
  const now = useServerNow(inbox?.serverTime, inbox?.receivedAt)
  const placed = inbox?.orders.filter((o) => o.status === "placed" && Date.parse(o.acceptBy) > now) ?? []
  return placed.map((o) => (
    <div key={o.id} className="flex flex-wrap items-center gap-4 rounded-lg border border-warning bg-warning-soft p-4 md:p-5">
      <p className="min-w-0 flex-[1_1_240px] text-label font-semibold">
        New order <span className="font-mono">{o.number}</span> · answer in <span className="tabular-nums">{formatLeft(Date.parse(o.acceptBy) - now)}</span>
      </p>
      <Button asChild className="max-md:w-full">
        <Link href="/vendor/orders">Open orders</Link>
      </Button>
    </div>
  ))
}
