"use client"

import { deliveryStaffActionSchema, formatPeso, type AdminDelivery, type DeliveryStaffAction } from "@creavent/shared"
import { ArrowLeftIcon, CheckIcon, CopyIcon, MapPinIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { ReasonSheet } from "@/components/vendor-orders/reason-sheet"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, InputPrefix } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { KeyValue } from "@/components/ui/key-value"
import { api } from "@/lib/api"
import { digitsPhone, driverNote, dropoffLines, pickupLines, pinText, spacedPhone } from "@/lib/delivery-copy"
import { deliveryBadge, providerTag } from "@/lib/order-labels"
import { clockTime } from "@/lib/server-clock"
import { cn } from "@/lib/utils"

const UNREACHABLE = { message: "We couldn't reach Creavent. Check your connection and try again." }
const ENDED = new Set(["delivered", "failed", "canceled"])
// Staff send it back before pickup; after it, the goods are with the rider, so it can only fail (00 §4).
const CAN_SEND_BACK = new Set(["booked", "rider_assigned"])
const CAN_FAIL = new Set(["needs_staff", "booked", "rider_assigned", "picked_up"])
const sendBackPicks = ["The rider canceled", "No rider took it", "Maxim canceled the booking"]
const failPicks = ["No rider found", "Rider couldn't find the booth", "Customer not reachable", "Not handed over"]

type Act = (body: DeliveryStaffAction) => Promise<string | null>

// /admin/deliveries/[id]: one delivery, booked in the Maxim app by hand (docs/event-shop/02-flows-and-pages.md
// P9, 03 §4.2 to §4.4). Drawn for the Maxim account holder's phone: the numbered copy blocks, then only the
// next step as the primary button, then Send back and Close as failed apart from it. A courier's delivery (the
// test courier, B8) moves on its own: staff only watch it, until it needs them (03 §3.6).
export function DeliveryPage({ id }: { id: string }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const key = ["admin", "deliveries", "one", id]
  const { data: d, isError } = useQuery({
    queryKey: key,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data && !ENDED.has(q.state.data.status) ? 5000 : false),
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/admin/deliveries/{id}", { params: { path: { id } } })
      if (!data) throw new Error(`GET /api/admin/deliveries/${id} failed with ${response.status}`)
      return data
    },
  })
  const [announcement, setAnnouncement] = React.useState("")
  const [sheet, setSheet] = React.useState<"send_back" | "fail" | null>(null)
  // The booth staff are closing as failed (05 §7.4).
  const [failing, setFailing] = React.useState<AdminDelivery["stops"][number] | null>(null)
  // Once booked, the next step moves to the top while staff are still scrolled down at the form they saved:
  // after a step saves, focus goes to the next one, which brings it into view.
  const nextStep = React.useRef<HTMLDivElement>(null)
  const stepped = React.useRef(false)
  React.useEffect(() => {
    if (!stepped.current) return
    stepped.current = false
    const el = nextStep.current
    el?.focus({ preventScroll: true })
    el?.scrollIntoView?.({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  }, [d?.status])

  if (isError && !d) return <Alert tone="danger">We couldn&apos;t load this delivery. Refresh to try again.</Alert>
  if (!d) return <p role="status" className="text-sm text-muted">Loading…</p>
  const badge = deliveryBadge[d.status]
  const tag = providerTag[d.provider]
  const from = d.status
  const byHand = d.provider === "staff_maxim"

  // Every step is guarded on the status shown here: a delivery that changed meanwhile is refused (02 P9).
  const act: Act = async (body) => {
    const res = await api.POST("/api/admin/deliveries/{id}/actions", { params: { path: { id } }, body }).catch(() => ({ data: undefined, error: UNREACHABLE }))
    if (!res.data) {
      const message = saveError(res.error).message
      toast.error(message)
      void queryClient.invalidateQueries({ queryKey: key })
      return message
    }
    void queryClient.invalidateQueries({ queryKey: ["admin", "deliveries"] })
    // Booked by hand instead: the new Maxim delivery has its own page (03 §3.6).
    if (res.data.id !== id) {
      queryClient.setQueryData(["admin", "deliveries", "one", res.data.id], res.data)
      router.replace(`/admin/deliveries/${res.data.id}`)
      return null
    }
    queryClient.setQueryData(key, res.data)
    setAnnouncement(`${res.data.order.number}: ${deliveryBadge[res.data.status].label}`)
    return null
  }
  // Set only once the step saved, so a poll showing someone else's change never moves focus. TanStack Query
  // re-renders on a later tick, so this lands before the render with the new status.
  const advance: Act = async (body) => {
    const refused = await act(body)
    if (!refused) stepped.current = true
    return refused
  }
  // One booth closed as failed before pickup: its goods are refunded and the rider still collects from the others.
  async function failBooth(reason: string) {
    if (!d || !failing) return null
    const res = await api
      .POST("/api/admin/orders/{id}/booths/{orderId}/fail", { params: { path: { id: d.order.id, orderId: failing.orderId } }, body: { reason } })
      .catch(() => ({ data: undefined, error: UNREACHABLE }))
    void queryClient.invalidateQueries({ queryKey: ["admin", "deliveries"] })
    if (!res.data) return saveError(res.error).message
    setAnnouncement(`${failing.orderNumber} closed as failed. A refund is due.`)
    setFailing(null)
    return null
  }
  const withReason = (action: "take_over" | "fail") => async (note: string) => {
    const refused = await act({ action, from, note })
    if (!refused) setSheet(null)
    return refused
  }

  return (
    <div className="flex flex-col gap-6">
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div className="flex flex-col gap-2">
        <Link href="/admin/deliveries" className="inline-flex min-h-11 items-center gap-2 self-start text-label text-muted no-underline hover:text-ink">
          <ArrowLeftIcon aria-hidden="true" className="size-5" />
          Deliveries
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-h1">{d.order.number}</h1>
          <Badge tone={badge.tone}>{badge.label}</Badge>
          {tag && <Badge dot={false}>{tag}</Badge>}
        </div>
        <p className="text-sm break-words">{[d.order.shopName, d.order.slotLabel, d.order.eventName].filter(Boolean).join(" · ")}</p>
        <p className="text-sm text-muted">
          {d.order.paidAt && <span>{`Paid ${clockTime(d.order.paidAt)} · `}</span>}
          <span className="tabular-nums">{`Charged ${formatPeso(d.order.deliveryFee)} · ${d.order.deliveryDistanceKm} km`}</span>
        </p>
      </div>
      {d.status === "needs_staff" && d.lastError && <Alert tone="warning">{byHand ? `Sent back: ${d.lastError}` : d.lastError}</Alert>}

      <div className="flex flex-col gap-6 md:grid md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-start">
        <div className="flex flex-col gap-4">
          {/* Copy, then book. Once booked, the next step comes first: the blocks are only for calls by then. */}
          {!byHand ? (
            <CourierStep d={d} tag={tag} act={act} />
          ) : d.status === "needs_staff" ? (
            <>
              <CopyBlocks d={d} onCopied={setAnnouncement} />
              <NextStep d={d} act={advance} />
            </>
          ) : (
            <>
              <div ref={nextStep} tabIndex={-1} role="group" aria-label="Next step" className="scroll-mt-4 outline-none">
                <NextStep d={d} act={advance} />
              </div>
              <CopyBlocks d={d} onCopied={setAnnouncement} />
            </>
          )}
          {(byHand ? CAN_SEND_BACK.has(d.status) || CAN_FAIL.has(d.status) : d.status === "needs_staff") && (
            <div className="flex flex-wrap gap-3 border-t border-border pt-4">
              {byHand && CAN_SEND_BACK.has(d.status) && (
                <Button variant="secondary" onClick={() => setSheet("send_back")}>
                  Send back to booking
                </Button>
              )}
              {CAN_FAIL.has(d.status) && (
                <Button variant="danger-ghost" onClick={() => setSheet("fail")}>
                  Close as failed
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <Booking d={d} />
          {d.stops.length > 1 && <Stops d={d} onFail={setFailing} />}
          <Parcel d={d} />
          <Log d={d} />
        </div>
      </div>

      <ReasonSheet
        open={sheet === "send_back"}
        onOpenChange={(open) => setSheet(open ? "send_back" : null)}
        onSubmit={withReason("take_over")}
        title="Send it back to booking?"
        description="It goes back to Needs staff with your reason, to book again in Maxim. No one is emailed."
        picks={sendBackPicks}
        otherLabel="What happened"
        submit="Send back to booking"
        busy="Sending back…"
        maxLength={500}
        variant="primary"
      />
      <ReasonSheet
        open={!!failing}
        onOpenChange={(open) => !open && setFailing(null)}
        onSubmit={failBooth}
        title={`Close ${failing?.orderNumber ?? ""} as failed?`}
        description="This booth's goods are refunded and both sides are emailed your reason. The rider still collects from the other booths."
        picks={["Out of stock", "Vendor not at the booth"]}
        otherLabel="Reason for the customer and the vendor"
        submit="Close this booth as failed"
        busy="Closing…"
        maxLength={300}
      />
      <ReasonSheet
        open={sheet === "fail"}
        onOpenChange={(open) => setSheet(open ? "fail" : null)}
        onSubmit={withReason("fail")}
        title={`Close ${d.order.number} as failed?`}
        description="The delivery and the order end as failed, and the customer and the vendor are emailed your reason. Record the refund outside the prototype."
        picks={failPicks}
        otherLabel="Reason for the customer and the vendor"
        submit="Close as failed"
        busy="Closing…"
        maxLength={500}
      />
    </div>
  )
}

// What was copied stays checked for this delivery on this phone (02 P9): a convenience kept in the browser,
// never a record.
function useCopied(id: string) {
  const storageKey = `creavent:copied:${id}`
  const [done, setDone] = React.useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as string[]
    } catch {
      return []
    }
  })
  const mark = (name: string) =>
    setDone((prev) => {
      const next = prev.includes(name) ? prev : [...prev, name]
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        // Private mode: the check lasts until a reload.
      }
      return next
    })
  return { done, mark }
}

type Copy = { name: string; label: string; what: string; text: string }

function CopyBlocks({ d, onCopied }: { d: AdminDelivery; onCopied: (text: string) => void }) {
  const { done, mark } = useCopied(d.id)
  const copy = async (c: Copy) => {
    try {
      await navigator.clipboard.writeText(c.text)
    } catch {
      return toast.error("Couldn't copy. Select the text and copy it.")
    }
    mark(c.name)
    onCopied(`Copied ${c.what}`)
  }
  const button = (c: Copy) => {
    const copied = done.includes(c.name)
    return (
      <Button key={c.name} variant="secondary" onClick={() => void copy(c)}>
        {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
        {copied ? c.label.replace(/^Copy/, "Copied") : c.label}
      </Button>
    )
  }
  const map = (url: string | null | undefined) =>
    url?.startsWith("https://") && (
      <Button asChild variant="secondary">
        <a href={url} target="_blank" rel="noopener noreferrer">
          <MapPinIcon aria-hidden="true" />
          Open map
        </a>
      </Button>
    )
  const pin = (lat: number | null | undefined, lng: number | null | undefined, leg: string): Copy[] =>
    lat != null && lng != null ? [{ name: `${leg}-pin`, label: "Copy coordinates", what: `the ${leg} coordinates`, text: pinText(lat, lng) }] : []

  const { pickup, dropoff } = d
  if (!pickup || !dropoff) return <Alert tone="warning">This order&apos;s addresses were removed after the retention period.</Alert>
  const pickupText = pickupLines(pickup)
  const dropoffText = dropoffLines(dropoff)
  const note = driverNote(d.order, pickup, dropoff)
  return (
    <>
      <Block n={1} title="Pickup" lines={pickupText}>
        {button({ name: "pickup", label: "Copy block", what: "the pickup block", text: pickupText.join("\n") })}
        {pickup.vendorPhone && button({ name: "vendor-phone", label: "Copy phone", what: "the vendor's phone", text: digitsPhone(pickup.vendorPhone) })}
        {pin(pickup.latitude, pickup.longitude, "pickup").map(button)}
        {map(pickup.mapsUrl)}
      </Block>
      <Block n={2} title="Drop-off" lines={dropoffText}>
        {button({ name: "dropoff", label: "Copy block", what: "the drop-off block", text: dropoffText.join("\n") })}
        {pin(dropoff.latitude, dropoff.longitude, "drop-off").map(button)}
        {map(dropoff.mapsUrl)}
      </Block>
      {dropoff.phone && (
        <Block n={3} title="Recipient phone" lines={[spacedPhone(dropoff.phone)]} help="Maxim texts this number when booked for someone else.">
          {button({ name: "recipient-phone", label: "Copy", what: "the recipient phone", text: digitsPhone(dropoff.phone) })}
        </Block>
      )}
      <Block n={4} title="Driver note" lines={[note]} help="Paste it into Maxim's comment field.">
        {button({ name: "note", label: "Copy", what: "the driver note", text: note })}
      </Block>
    </>
  )
}

function Block({ n, title, lines, help, children }: { n: number; title: string; lines: string[]; help?: string; children: React.ReactNode }) {
  const headingId = React.useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <h2 id={headingId} className="flex items-center gap-2 text-h3">
        <span className="inline-flex size-6 items-center justify-center rounded-pill bg-sunken text-cap font-semibold tabular-nums">{n}</span> {title}
      </h2>
      {help && <p className="text-help text-muted">{help}</p>}
      <div className="flex flex-col gap-0.5 rounded-md bg-sunken p-3 font-mono text-sm">
        {lines.map((l, i) => (
          <p key={i} className={l.startsWith("https://") ? "break-all" : "break-words whitespace-pre-wrap"}>
            {l}
          </p>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  )
}

// A courier's delivery: it books and moves on its own. Once it needs staff, the way out is to book it by hand in Maxim
// (a new staff_maxim delivery with the copy blocks), or Close as failed below (03 §3.6).
function CourierStep({ d, tag, act }: { d: AdminDelivery; tag: string | undefined; act: Act }) {
  const [busy, setBusy] = React.useState(false)
  // After pickup a second rider can't fetch the goods (00 §4): only Close as failed, below.
  if (d.status === "needs_staff" && d.pickedUpAt) return <p className="rounded-lg border border-border bg-surface p-4 text-body md:p-5">The rider already has the order, so it can&apos;t be booked again. Close it as failed if it doesn&apos;t arrive.</p>
  if (d.status === "needs_staff") {
    return (
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
        <p className="text-body">The courier couldn&apos;t finish this delivery. Book it in the Maxim app by hand instead: it opens with the copy blocks, ready to book.</p>
        <Button
          block
          className="h-12"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await act({ action: "rebook", from: d.status })
            setBusy(false)
          }}
        >
          Book it by hand instead
        </Button>
      </section>
    )
  }
  if (d.status === "canceled") return <Alert tone="info">Canceled, to book it by hand instead. The new delivery is in Deliveries.</Alert>
  if (d.status === "delivered" || d.status === "failed") return <NextStep d={d} act={act} />
  return <p className="rounded-lg border border-border bg-surface p-4 text-body md:p-5">{`The ${(tag ?? "courier").toLowerCase()} books and moves this delivery on its own. Nothing to do unless it comes back to Needs staff.`}</p>
}

// Only the next step is the primary button (02 P9, step 9).
function NextStep({ d, act }: { d: AdminDelivery; act: Act }) {
  const [busy, setBusy] = React.useState(false)
  const step = (body: DeliveryStaffAction) => async () => {
    setBusy(true)
    await act(body)
    setBusy(false)
  }
  if (d.status === "needs_staff") return <BookingForm from={d.status} act={act} />
  if (d.status === "booked") return <RiderForm from={d.status} act={act} />
  if (d.status === "rider_assigned" || d.status === "picked_up") {
    const pickUp = d.status === "rider_assigned"
    return (
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
        <p className="text-body">{pickUp ? "When Maxim shows the rider has the order:" : "When Maxim shows the trip finished:"}</p>
        <Button block className="h-12" disabled={busy} onClick={step({ action: pickUp ? "pick_up" : "deliver", from: d.status })}>
          {pickUp ? "Mark picked up" : "Mark delivered"}
        </Button>
      </section>
    )
  }
  if (d.status === "delivered") return <Alert tone="success">{`Delivered at ${d.deliveredAt ? clockTime(d.deliveredAt) : ""}. The order is completed.`}</Alert>
  if (d.status === "failed") return <Alert tone="danger">{`Closed as failed: ${d.order.failReason ?? d.lastError ?? ""}. Both sides were emailed.`}</Alert>
  return null
}

// The messages of the shared schema, by field.
function fieldErrors(input: DeliveryStaffAction) {
  const result = deliveryStaffActionSchema.safeParse(input)
  if (result.success) return null
  return Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message])) as Record<string, string>
}

function BookingForm({ from, act }: { from: AdminDelivery["status"]; act: Act }) {
  const [ref, setRef] = React.useState("")
  const [fare, setFare] = React.useState("")
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const body: DeliveryStaffAction = { action: "book", from, externalRef: ref, fareAmount: fare.trim() === "" ? Number.NaN : Number(fare) }
    const bad = fieldErrors(body)
    setErrors(bad ?? {})
    if (bad) return
    setBusy(true)
    await act(body)
    setBusy(false)
  }
  return (
    <form onSubmit={submit} noValidate aria-label="Enter the booking" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-5">
      <p className="text-body">After you book it in Maxim for someone else, enter what Maxim shows.</p>
      <Field label="Maxim booking reference" htmlFor="externalRef" error={errors.externalRef}>
        <Input id="externalRef" value={ref} maxLength={60} autoComplete="off" aria-invalid={!!errors.externalRef} onChange={(e) => setRef(e.target.value)} />
      </Field>
      <Field label="Fare" htmlFor="fareAmount" help="What Maxim charges for the trip." error={errors.fareAmount}>
        <InputPrefix prefix="₱">
          <Input id="fareAmount" inputMode="decimal" value={fare} aria-invalid={!!errors.fareAmount} onChange={(e) => setFare(e.target.value)} />
        </InputPrefix>
      </Field>
      <Button type="submit" block className="h-12" disabled={busy}>
        Save booking
      </Button>
    </form>
  )
}

function RiderForm({ from, act }: { from: AdminDelivery["status"]; act: Act }) {
  const [name, setName] = React.useState("")
  const [phone, setPhone] = React.useState("")
  const [plate, setPlate] = React.useState("")
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const body: DeliveryStaffAction = { action: "assign_rider", from, riderName: name, riderPhone: phone, vehiclePlate: plate }
    const bad = fieldErrors(body)
    setErrors(bad ?? {})
    if (bad) return
    setBusy(true)
    await act(body)
    setBusy(false)
  }
  return (
    <form onSubmit={submit} noValidate aria-label="Enter the rider" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-5">
      <p className="text-body">When Maxim assigns a rider, copy their details from the app.</p>
      <Field label="Rider's name" htmlFor="riderName" error={errors.riderName}>
        <Input id="riderName" value={name} maxLength={100} autoComplete="off" aria-invalid={!!errors.riderName} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Rider's mobile number" htmlFor="riderPhone" error={errors.riderPhone}>
        <InputPrefix prefix="+63">
          <Input id="riderPhone" type="tel" inputMode="tel" value={phone} autoComplete="off" aria-invalid={!!errors.riderPhone} onChange={(e) => setPhone(e.target.value)} />
        </InputPrefix>
      </Field>
      <Field label="Plate" optional htmlFor="vehiclePlate" help="None for a courier on foot or on a bicycle." error={errors.vehiclePlate}>
        <Input id="vehiclePlate" value={plate} maxLength={20} autoComplete="off" autoCapitalize="characters" className="uppercase" aria-invalid={!!errors.vehiclePlate} onChange={(e) => setPlate(e.target.value)} />
      </Field>
      <Button type="submit" block className="h-12" disabled={busy}>
        Save rider
      </Button>
    </form>
  )
}

function Booking({ d }: { d: AdminDelivery }) {
  if (!d.externalRef) return null
  // Sent back: the old booking stays until a new one replaces it, so it reads as past, with no rider to call. Also
  // once closed as failed from there; a failure after booking keeps the rider's mobile.
  const past = d.status === "needs_staff" || (d.status === "failed" && d.events.findLast((e) => e.toStatus === "failed" && e.fromStatus !== "failed")?.fromStatus === "needs_staff")
  const title = past ? "Previous booking (sent back)" : "Booking"
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3 rounded-lg border border-border p-4 md:p-5", past ? "bg-sunken text-muted" : "bg-surface")}>
      <h2 className="text-h3">{title}</h2>
      <KeyValue
        className="md:grid-cols-1 md:gap-y-1 [&_dd]:break-words md:[&_dd]:mb-2"
        items={[
          { key: d.provider === "staff_maxim" ? "Maxim reference" : "Courier reference", value: <span className="font-mono">{d.externalRef}</span> },
          ...(d.fareAmount !== null ? [{ key: "Fare paid", value: <span className="tabular-nums">{`${formatPeso(d.fareAmount)} (charged ${formatPeso(d.order.deliveryFee)})`}</span> }] : []),
          ...(d.riderName ? [{ key: "Rider", value: [d.riderName, d.vehiclePlate].filter(Boolean).join(" · ") }] : []),
          ...(d.riderPhone && !past
            ? [{ key: "Rider's mobile", value: <a href={`tel:${d.riderPhone}`} className="inline-flex min-h-11 items-center tabular-nums">{spacedPhone(d.riderPhone)}</a> }]
            : []),
        ]}
      />
    </section>
  )
}

// Every booth the rider collects from, in slot order (05 §7.4). A booth that failed stays listed, struck through.
// One can be closed as failed until the rider has picked up.
function Stops({ d, onFail }: { d: AdminDelivery; onFail: (stop: AdminDelivery["stops"][number]) => void }) {
  const open = !ENDED.has(d.status) && d.status !== "picked_up"
  return (
    <section aria-label="Booths to collect from" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <h2 className="text-h3">Booths to collect from</h2>
      <ul className="flex flex-col divide-y divide-border">
        {d.stops.map((s) => {
          const failed = s.status === "failed"
          const count = s.items.reduce((n, i) => n + i.quantity, 0)
          return (
            <li key={s.orderId} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className={cn("text-label font-semibold break-words", failed && "text-muted line-through")}>{`${s.slotLabel} · ${s.shopName}`}</p>
                {failed && <Badge tone="danger">Failed</Badge>}
              </div>
              <p className="text-sm text-muted">{[s.vendorName, `${count} ${count === 1 ? "item" : "items"}`].filter(Boolean).join(" · ")}</p>
              {!failed && (
                <div className="flex flex-wrap gap-2">
                  {s.vendorPhone && (
                    <Button asChild variant="secondary">
                      <a href={`tel:${s.vendorPhone}`}>{`Call ${s.vendorName ?? s.shopName}`}</a>
                    </Button>
                  )}
                  {open && s.status === "paid" && (
                    <Button variant="danger-ghost" onClick={() => onFail(s)}>
                      Close <span className="sr-only">{s.shopName}</span> as failed
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Parcel({ d }: { d: AdminDelivery }) {
  const count = d.order.items.reduce((s, i) => s + i.quantity, 0)
  return (
    <section aria-label="Parcel" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <h2 className="text-h3">Parcel</h2>
      <p className="text-sm">{`${count} ${count === 1 ? "item" : "items"}, non-food. Value ${formatPeso(d.order.subtotal)}.`}</p>
      <ul className="flex flex-col gap-1 text-sm">
        {d.order.items.map((i, n) => (
          <li key={n} className="break-words">{`${i.quantity} x ${i.name}`}</li>
        ))}
      </ul>
    </section>
  )
}

function Log({ d }: { d: AdminDelivery }) {
  const headingId = React.useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <h2 id={headingId} className="text-h3">
        Log
      </h2>
      <ol className="flex flex-col gap-2 text-sm">
        {d.events.map((e) => (
          <li key={e.id} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">{[e.toStatus ? deliveryBadge[e.toStatus].label : "Note", e.actorName, e.note].filter(Boolean).join(" · ")}</span>
            <span className="shrink-0 text-muted tabular-nums">{clockTime(e.createdAt)}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
