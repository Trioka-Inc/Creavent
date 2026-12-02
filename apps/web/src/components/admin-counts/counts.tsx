"use client"

import { formatPeso, type AdminCounts } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"
import * as React from "react"

import { Alert } from "@/components/ui/alert"
import { inputClass } from "@/components/ui/input"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"

const whole = (n: number) => n.toLocaleString("en-PH")
const percent = new Intl.NumberFormat("en-PH", { style: "percent", maximumFractionDigits: 0 })
const km = (n: number) => `${n.toLocaleString("en-PH", { maximumFractionDigits: 2 })} km`
// The fare minus the fee: what Troika absorbed (+) or kept (−).
function signed(n: number) {
  const cents = Math.round(n * 100) / 100
  return cents === 0 ? "₱0" : `${cents > 0 ? "+" : "−"}${formatPeso(Math.abs(cents))}`
}

export function duration(seconds: number) {
  const s = Math.round(seconds)
  if (s < 60) return `${s} s`
  if (s < 3600) return [`${Math.floor(s / 60)} min`, s % 60 ? `${s % 60} s` : ""].filter(Boolean).join(" ")
  const m = Math.floor((s % 3600) / 60)
  return [`${whole(Math.floor(s / 3600))} h`, m ? `${m} min` : ""].filter(Boolean).join(" ")
}

const none = <span className="text-muted">None</span>
// Tighter cells and wrapping headers on phones, so most tables fit 375 px; wider ones scroll in their box.
const cell = "max-md:px-3"
const head = cn(cell, "align-bottom whitespace-normal")
const headNum = cn(head, "text-right")
const num = cn(cell, "text-right tabular-nums whitespace-nowrap")
// Long or unbroken names wrap inside their column instead of widening the table.
const name = cn(cell, "min-w-28 [overflow-wrap:anywhere]")

function Section({ title, label, children }: { title: string; label?: string; children: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4 md:rounded-lg md:border md:border-border md:bg-surface md:p-5">
      <h2 id={id} className="text-h3 text-balance">
        {label && <span className="font-mono text-muted">{label}</span>}
        {label ? ` ${title}` : title}
      </h2>
      {children}
    </section>
  )
}

function Metric({ label, value, detail }: { label: string; value: string | null; detail: string }) {
  const id = React.useId()
  return (
    <div role="group" aria-labelledby={id} className="flex min-w-0 flex-col gap-1 rounded-lg bg-sunken px-4 py-3">
      <p id={id} className="text-label text-muted">
        {label}
      </p>
      <p className="text-stat tabular-nums [overflow-wrap:anywhere]">{value ?? none}</p>
      <p className="text-sm text-muted">{detail}</p>
    </div>
  )
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-muted">{children}</p>
const Note = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted">{children}</p>
const share = (s: number | null) => (s === null ? null : percent.format(s))
const money = (n: number | null) => (n === null ? none : formatPeso(n))

// /admin/counts (docs/event-shop/00-overview.md §1, 04 §2 B7): what the demo counted for H1 to H6 (H6 from 05 §1), and the
// delivery fee against the fare by distance, to calibrate the fee config. Each number's meaning is in
// docs/event-shop/01-data-and-api.md §5.10. Read once when opened; no live refresh.
export function CountsPage() {
  const [eventId, setEventId] = React.useState("")
  const { data, isError, isPlaceholderData } = useQuery({
    queryKey: ["admin", "counts", eventId],
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/admin/counts", { params: { query: eventId ? { eventId } : {} } })
      if (!data) throw new Error(`GET /api/admin/counts failed with ${response.status}`)
      return data
    },
  })

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-h1">Counts</h1>
        <p className="text-muted">What the prototype has counted so far, for each hypothesis we test.</p>
      </div>
      {isError && !data ? (
        <Alert tone="danger">We couldn&apos;t load the counts. Refresh to try again.</Alert>
      ) : !data ? (
        <p role="status" className="text-sm text-muted">
          Loading…
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5 md:max-w-md">
            <label htmlFor="counts-event" className="text-label">
              Event
            </label>
            <select id="counts-event" className={cn(inputClass, "h-11")} value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">All events</option>
              {data.events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>
          <Counts data={data} loading={isPlaceholderData} />
        </>
      )}
    </div>
  )
}

// While another event's counts load, the last ones stay, dimmed and marked busy.
function Counts({ data: { views, vendorOrders, answers, delivery, slotPrices, baskets, fees }, loading }: { data: AdminCounts; loading: boolean }) {
  const answered = answers.accepted + answers.declined + answers.expired
  return (
    <div aria-busy={loading} className={cn("flex flex-col gap-8 transition-opacity duration-150 md:gap-6", loading && "opacity-60")}>
      <Section label="H1" title="Consumers browse a market online before and during it">
        {views.length === 0 ? (
          <Empty>No visits counted yet.</Empty>
        ) : (
          <Table>
            <TableCaption>Visits per event</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className={head}>Event</TableHead>
                <TableHead className={headNum}>Market page visits</TableHead>
                <TableHead className={headNum}>Product views</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {views.map((v) => (
                <TableRow key={v.eventId}>
                  <TableCell className={name}>{v.eventName}</TableCell>
                  <TableCell className={num}>{whole(v.marketVisits)}</TableCell>
                  <TableCell className={num}>{whole(v.productViews)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Note>Each time a market page or a product opens in a browser, so one person can count more than once.</Note>
      </Section>

      <Section label="H2" title="Consumers order from booths during the market">
        {vendorOrders.length === 0 ? (
          <Empty>No orders yet.</Empty>
        ) : (
          <>
            <Table>
              <TableCaption>Orders per shop and event</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Shop</TableHead>
                  <TableHead className={headNum}>Orders</TableHead>
                  <TableHead className={headNum}>Paid</TableHead>
                  <TableHead className={headNum}>Average paid order</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Read only and never reordered, and two shops can share a name. */}
                {vendorOrders.map((v, i) => (
                  <TableRow key={i}>
                    <TableCell className={name}>
                      <span className="block font-medium">{v.shopName}</span>
                      <span className="block text-muted">{v.eventName}</span>
                    </TableCell>
                    <TableCell className={num}>{whole(v.orders)}</TableCell>
                    <TableCell className={num}>{whole(v.paidOrders)}</TableCell>
                    <TableCell className={num}>{money(v.averageOrderValue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Note>Orders count every order placed. The average is of paid orders, goods only, without delivery.</Note>
          </>
        )}
      </Section>

      <Section label="H3" title="Vendors answer orders in time from their booth">
        {answered === 0 ? (
          <Empty>No orders answered yet.</Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Metric label="Accepted" value={share(answers.acceptanceRate)} detail={`${whole(answers.accepted)} of ${whole(answered)} answered or expired`} />
            <Metric label="Time to answer" value={answers.medianAnswerSeconds === null ? null : duration(answers.medianAnswerSeconds)} detail="Median" />
            <Metric label="Expired" value={share(answers.expiredShare)} detail={`${whole(answers.expired)} of ${whole(answered)}`} />
          </div>
        )}
      </Section>

      <Section label="H4" title="Delivery can be booked reliably">
        {delivery.booked === 0 && delivery.ended === 0 ? (
          <Empty>No deliveries booked yet.</Empty>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Metric label="Booked without staff" value={share(delivery.withoutStaffShare)} detail={`${whole(delivery.bookedWithoutStaff)} of ${whole(delivery.booked)} booked`} />
              <Metric label="Payment to rider" value={delivery.medianPaidToRiderSeconds === null ? null : duration(delivery.medianPaidToRiderSeconds)} detail="Median" />
              <Metric label="Failed" value={share(delivery.failedShare)} detail={`${whole(delivery.failed)} of ${whole(delivery.ended)} that ended`} />
            </div>
            {delivery.withoutStaffShare === 0 && <Note>Deliveries staff book in the Maxim app, and those the courier hands to staff, don&apos;t count as booked without staff.</Note>}
          </>
        )}
      </Section>

      <Section label="H5" title="Organizers want slot prices kept private">
        {slotPrices.events === 0 ? (
          <Empty>No events yet.</Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Metric label="Slot prices for approved vendors only" value={share(slotPrices.share)} detail={`${whole(slotPrices.approvedVendors)} of ${whole(slotPrices.events)} events`} />
          </div>
        )}
        <Note>Organizer events past draft, across all events whatever the filter.</Note>
      </Section>

      <Section label="H6" title="Shoppers buy from more than one booth when one basket covers the market">
        {baskets.placed === 0 ? (
          <Empty>No baskets yet.</Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Metric
              label="Orders from 2 or more booths"
              value={share(baskets.multiBoothShare)}
              detail={`${whole(baskets.multiBooth)} of ${whole(baskets.placed)} orders · ${baskets.averageBooths ?? "None"} booths on average`}
            />
            <Metric
              label="Paid orders from 2 or more booths"
              value={share(baskets.paidMultiBoothShare)}
              detail={baskets.paid ? `${whole(baskets.paidMultiBooth)} of ${whole(baskets.paid)} paid orders · ${baskets.paidAverageBooths ?? "None"} booths on average` : "No paid orders yet"}
            />
          </div>
        )}
        <Note>One order is one checkout, whatever the number of booths in it.</Note>
      </Section>

      <Section title="Delivery fee against the fare">
        <Note>The fee the consumer paid against the fare Troika paid the rider, for delivered orders. Plus means Troika paid more than it charged.</Note>
        {fees.total.deliveries === 0 ? (
          <Empty>No delivered orders yet.</Empty>
        ) : (
          <>
            <Table>
              <TableCaption>By distance</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Distance</TableHead>
                  <TableHead className={headNum}>Fare minus fee</TableHead>
                  <TableHead className={headNum}>Delivered</TableHead>
                  <TableHead className={headNum}>Average fee</TableHead>
                  <TableHead className={headNum}>Average fare</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...fees.bands, { ...fees.total, label: "All" }].map((b) => (
                  <TableRow key={b.label} className={cn(b.label === "All" && "font-semibold")}>
                    <TableCell className={cn(cell, "whitespace-nowrap")}>{b.label}</TableCell>
                    <TableCell className={num}>{b.averageDifference === null ? none : signed(b.averageDifference)}</TableCell>
                    <TableCell className={num}>{whole(b.deliveries)}</TableCell>
                    <TableCell className={num}>{money(b.averageFee)}</TableCell>
                    <TableCell className={num}>{money(b.averageFare)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Table>
              <TableCaption>Delivered orders, latest first</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Order</TableHead>
                  <TableHead className={headNum}>Distance</TableHead>
                  <TableHead className={headNum}>Fare minus fee</TableHead>
                  <TableHead className={headNum}>Fee</TableHead>
                  <TableHead className={headNum}>Fare</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fees.deliveries.map((d) => (
                  <TableRow key={d.orderNumber}>
                    <TableCell className={name}>
                      <span className="block font-mono font-semibold">{d.orderNumber}</span>
                      <span className="block text-muted">{d.eventName}</span>
                    </TableCell>
                    <TableCell className={num}>{km(d.distanceKm)}</TableCell>
                    <TableCell className={num}>{signed(d.fare - d.fee)}</TableCell>
                    <TableCell className={num}>{formatPeso(d.fee)}</TableCell>
                    <TableCell className={num}>{formatPeso(d.fare)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {fees.deliveries.length < fees.total.deliveries && <Note>{`The latest ${whole(fees.deliveries.length)} of ${whole(fees.total.deliveries)} delivered orders.`}</Note>}
          </>
        )}
      </Section>
    </div>
  )
}
