"use client"

import { formatPeso, MAX_ORDER_QUANTITY, phoneSchema, type Address, type OrderQuote } from "@creavent/shared"
import { MinusIcon, PlusIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import * as React from "react"

import { useAddresses } from "@/components/addresses/queries"
import { GoogleButton } from "@/components/auth/google-button"
import { saveError } from "@/components/events/queries"
import { StickyActionBar } from "@/components/layout/sticky-action-bar"
import { turnOnSound } from "@/components/vendor-orders/sound"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ChoiceCard } from "@/components/ui/choice-card"
import { Field, InputPrefix } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { KeyValue } from "@/components/ui/key-value"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { sheetMotion } from "@/components/vendor-orders/reason-sheet"
import { api } from "@/lib/api"
import { basketQuery, clearBasket, parseBasketQuery, readBasket, removeBooth, setQuantity, type BasketBooth } from "@/lib/basket"
import { marketPath } from "@/lib/market"
import { useOrderingStatus } from "@/lib/ordering"
import { googleReturn, legalPath, meQueryKey, useMe, usePublicConfig } from "@/lib/queries"
import { cn } from "@/lib/utils"

type Line = { productId: string; quantity: number }
type QuoteError = { message: string; details: { path: string; message: string }[] }
type Item = { productId: string; name: string; quantity: number; unitPrice: number; lineTotal: number; photoUrl: string | null }
type Group = { vendorProfileId: string | null; shopName: string | null; slotLabel: string | null; items: Item[]; subtotal: number | null }

// /events/[slug]/shop/checkout (docs/event-shop/02-flows-and-pages.md P5,
// §3.2; 05 §7.2): items from any booths at the market, grouped by booth, with
// one delivery fee. The basket comes from the address (?items=), checked by
// the quote; the order is placed with the prices and fee the page showed, and
// the API refuses it if either changed. A booth that refuses refuses the whole
// order, so the page names it and offers Remove from basket.
export function Checkout({ slug }: { slug: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const queryClient = useQueryClient()
  const lines = React.useMemo(() => parseBasketQuery(params.get("items")), [params])
  const at = (next: Line[]) => `${marketPath(slug)}/checkout${next.length ? `?${basketQuery(next)}` : ""}`
  const here = at(lines)
  const { data: me } = useMe()
  const { status, banner, isError: noStatus } = useOrderingStatus(slug)
  const { data: addresses } = useAddresses()
  const [addressId, setAddressId] = React.useState<string | null>(null)
  const address = addresses?.find((a) => a.id === addressId) ?? addresses?.find((a) => a.isDefault) ?? addresses?.[0] ?? null
  const [placing, setPlacing] = React.useState(false)
  const [refusal, setRefusal] = React.useState<string | null>(null)

  const quote = useQuery({
    queryKey: ["quote", slug, address?.id, lines],
    // With no address yet, the quote still checks the items and answers their subtotal (02 P5).
    enabled: Boolean(me && status && addresses && lines.length),
    retry: false,
    queryFn: async (): Promise<OrderQuote> => {
      const { data, error } = await api.POST("/api/events/{slug}/orders/quote", { params: { path: { slug } }, body: { addressId: address?.id, items: lines } })
      if (!data) throw saveError(error) as QuoteError
      return data
    },
  })

  React.useEffect(() => {
    if (me?.needsLegal) router.replace(legalPath(here))
  }, [me, router, here])

  if (me === null) return <SignedOut next={here} />
  // A canceled, hidden or ended market answers 404 (01 §5.2).
  if (noStatus && !status) return <p className="text-body-lg">This market isn&apos;t taking orders online right now.</p>
  if (!me || !status || !addresses) return <p role="status" className="text-sm text-muted">Loading…</p>
  const back = { href: marketPath(slug), label: `Back to ${status.eventName}` }
  if (!lines.length) {
    return (
      <div className="flex max-w-[560px] flex-col items-start gap-4 py-8">
        <p className="text-h2">Your basket is empty.</p>
        <Button asChild variant="secondary" className="h-auto min-h-11 max-w-full py-2 text-center whitespace-normal">
          <Link href={back.href}>{back.label}</Link>
        </Button>
      </div>
    )
  }

  const q = quote.data
  const quoteError = quote.error as QuoteError | null
  const gone = new Set(quoteError?.details.map((d) => d.path) ?? [])
  const stored = readBasket()
  const storedItems = stored?.booths.flatMap((b) => b.items) ?? []
  // A refused quote has no booths: group the lines by this browser's basket, with the basket's own names.
  const groups: Group[] = q?.booths
    ? q.booths.map((b) => ({ vendorProfileId: b.vendorProfileId, shopName: b.shopName, slotLabel: b.slotLabel, items: b.items, subtotal: b.subtotal }))
    : groupStored(lines, stored?.booths ?? [], status.booths)
  const d = q?.delivery
  // A price the vendor changed after the item went in this browser's basket (02 P5). The quote's price is the one shown and placed.
  const repriced = (q?.items ?? []).flatMap((i) => {
    const was = storedItems.find((b) => b.productId === i.productId)?.price
    return was !== undefined && was !== i.unitPrice ? [`The price of ${i.name} changed from ${formatPeso(was)} to ${formatPeso(i.unitPrice)}. Check your basket and place the order again.`] : []
  })
  const closed = groups.flatMap((g) => (status.booths.some((b) => b.vendorProfileId === g.vendorProfileId && !b.takingOrders) ? [g.vendorProfileId] : []))
  // A refusal naming a booth (closed, not at the market) shows in that booth's group.
  const named = (text: string | null | undefined) => (text ? (groups.find((g) => g.shopName && text.includes(g.shopName))?.vendorProfileId ?? null) : null)
  const refusedBooth = named(refusal) ?? (gone.size ? null : named(quoteError?.message))
  const ready = Boolean(q && d?.inRange && me.phone && address && banner?.open && !closed.length && !placing)

  function setLines(next: Line[]) {
    for (const l of lines) if (!next.some((n) => n.productId === l.productId)) setQuantity(l.productId, 0)
    for (const n of next) setQuantity(n.productId, n.quantity)
    setRefusal(null)
    router.replace(at(next))
  }

  function removeGroup(g: Group) {
    if (g.vendorProfileId) removeBooth(g.vendorProfileId)
    setLines(lines.filter((l) => !g.items.some((i) => i.productId === l.productId)))
  }

  async function place() {
    if (!q || !d?.inRange || !address) return
    // The tap lets the order page play the accepted chime without another one (02 P5).
    void turnOnSound()
    setPlacing(true)
    setRefusal(null)
    const res = await api
      .POST("/api/events/{slug}/orders", {
        params: { path: { slug } },
        body: { addressId: address.id, items: q.items!.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice })), deliveryFee: d.fee! },
      })
      .catch(() => ({ data: undefined, error: { message: "We couldn't reach Creavent. Check your connection and try again." } }))
    if (!res.data) {
      setPlacing(false)
      setRefusal(saveError(res.error).message)
      void queryClient.invalidateQueries({ queryKey: ["quote", slug] })
      return
    }
    clearBasket()
    router.push(`/orders/${res.data.id}`)
  }

  const several = groups.length > 1
  const placeLabel = `Place order${q?.total ? ` · ${formatPeso(q.total)}` : ""}`
  return (
    <div className="flex flex-col gap-6 max-md:pb-64 md:grid md:grid-cols-[minmax(0,1fr)_360px] md:items-start md:gap-8">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Link href={back.href} className="-ml-1 inline-flex min-h-11 items-center self-start px-1 text-label text-muted no-underline hover:text-ink">
            {back.label}
          </Link>
          <h1 className="text-h1">Review your order</h1>
          <p className="text-sm text-muted break-words">{`${status.eventName}${status.venueName ? `, ${status.venueName}` : ""}`}</p>
        </div>
        {banner && !banner.open && <Alert tone="info">{banner.text}</Alert>}

        {quote.isPending && !quoteError ? (
          <p className="text-sm text-muted">Checking your basket…</p>
        ) : (
          groups.map((g) => (
            <BoothGroup
              key={g.vendorProfileId ?? "other"}
              group={g}
              gone={gone}
              problem={closed.includes(g.vendorProfileId) ? `${g.shopName} isn't taking orders right now.` : refusedBooth === g.vendorProfileId ? (named(refusal) ? refusal : quoteError?.message) : null}
              onQuantity={(productId, quantity) => setLines(lines.map((l) => (l.productId === productId ? { ...l, quantity } : l)))}
              onRemove={(productId) => setLines(lines.filter((l) => l.productId !== productId))}
              onRemoveBooth={() => removeGroup(g)}
            />
          ))
        )}
        {quoteError && !gone.size && !refusedBooth && <Alert tone="danger">{quoteError.message}</Alert>}
        {repriced.map((text) => (
          <Alert key={text} tone="warning">
            {text}
          </Alert>
        ))}

        <DeliverTo addresses={addresses} address={address} onPick={setAddressId} next={here} />
        {!me.phone && <PhoneField fullName={me.fullName} />}

        <section aria-labelledby="fee-h" className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4 md:p-5">
          <h2 id="fee-h" className="sr-only">
            Delivery fee
          </h2>
          {!address ? (
            <p className="text-sm text-muted">Add an address to see the delivery fee.</p>
          ) : quote.isFetching && !d ? (
            <p className="text-label">Working out the delivery fee</p>
          ) : d?.inRange ? (
            <>
              <p className="text-label tabular-nums">{`Delivery ${formatPeso(d.fee!)} · ${d.distanceKm} km`}</p>
              <p className="text-help text-muted">Based on the distance from the market to your address. You pay us, and we book and pay the rider.</p>
            </>
          ) : d ? (
            <p className="text-label text-warning-ink">Too far for delivery from this market.</p>
          ) : null}
        </section>

        <div className="rounded-lg bg-sunken p-4 text-sm md:p-5">
          <p className="mb-2 font-semibold">How it works</p>
          <ol className="flex list-decimal flex-col gap-1 pl-5">
            <li>{`${several || !groups[0]?.shopName ? "Each booth has" : `${groups[0].shopName} has`} ${status.acceptMinutes} ${status.acceptMinutes === 1 ? "minute" : "minutes"} to accept.`}</li>
            <li>When they answer, you pay. Keep the order page open and we&apos;ll play a sound.</li>
            <li>{`We book ${several ? "one rider to bring everything" : "a rider to bring it"} to you. Nothing is charged until you pay.`}</li>
          </ol>
        </div>
      </div>

      <section aria-label="Totals" className="flex flex-col gap-3 md:sticky md:top-6 md:rounded-lg md:border md:border-border md:bg-surface md:p-5 md:shadow-md">
        <KeyValue
          className="grid-cols-[1fr_auto] md:grid-cols-[1fr_auto] [&_dd]:mb-0 [&_dd]:text-right [&_dd]:tabular-nums"
          items={[
            { key: "Items", value: q?.subtotal !== undefined ? formatPeso(q.subtotal) : "…" },
            // The fee and the total need an address: the fee section above asks for one.
            ...(address
              ? [
                  { key: "Delivery", value: d?.inRange ? formatPeso(d.fee!) : "…" },
                  { key: <span className="font-semibold text-ink">Total</span>, value: <span className="font-semibold">{q?.total ? formatPeso(q.total) : "…"}</span> },
                ]
              : []),
          ]}
        />
        <p className="text-help text-muted">Test mode. No real money moves.</p>
        {/* The privacy notice and the vendor line sit right above Place order (02 P5, 00 §4): a notice, no check box. Draft wording, for the lawyer. */}
        <StickyActionBar className="flex-col items-stretch gap-2 md:static md:border-0 md:p-0 md:shadow-none">
          {several && <p className="text-help">Each booth accepts its part. You pay only for what they accept, and one rider brings everything.</p>}
          <p className="text-help text-muted">
            To deliver this order, we share your name, mobile number, delivery address and map pin with the courier and the rider they assign. They use these details only to pick up and deliver this order.{" "}
            <Link href="/privacy" className="underline">
              Privacy notice
            </Link>
          </p>
          <p className="text-help text-muted">{`${several ? "Each vendor" : "The vendor"} will see your first name, barangay, city and mobile number so they can prepare your order and contact you about it.`}</p>
          {refusal && !named(refusal) && (
            <p role="alert" className="text-help text-danger-ink">
              {refusal}
            </p>
          )}
          <Button variant="brand" block className="h-12" disabled={!ready} onClick={place}>
            {placing ? "Placing your order…" : placeLabel}
          </Button>
        </StickyActionBar>
      </section>
    </div>
  )
}

// The lines grouped by this browser's basket when the quote can't say; lines it doesn't know go last, unnamed.
function groupStored(lines: Line[], booths: BasketBooth[], atMarket: { vendorProfileId: string; slotLabel: string }[]): Group[] {
  const item = (l: Line, name = "An item"): Item => ({ ...l, name, photoUrl: null, unitPrice: 0, lineTotal: 0 })
  const groups: Group[] = booths.flatMap((b) => {
    const mine = lines.flatMap((l) => {
      const known = b.items.find((i) => i.productId === l.productId)
      return known ? [item(l, known.name)] : []
    })
    return mine.length ? [{ vendorProfileId: b.vendorProfileId, shopName: b.shopName, slotLabel: atMarket.find((m) => m.vendorProfileId === b.vendorProfileId)?.slotLabel ?? null, items: mine, subtotal: null }] : []
  })
  const rest = lines.filter((l) => !groups.some((g) => g.items.some((i) => i.productId === l.productId)))
  return rest.length ? [...groups, { vendorProfileId: null, shopName: null, slotLabel: null, items: rest.map((l) => item(l)), subtotal: null }] : groups
}

function BoothGroup({
  group: g,
  gone,
  problem,
  onQuantity,
  onRemove,
  onRemoveBooth,
}: {
  group: Group
  gone: Set<string>
  problem: string | null | undefined
  onQuantity: (productId: string, quantity: number) => void
  onRemove: (productId: string) => void
  onRemoveBooth: () => void
}) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="min-w-0 text-h3 break-words">
          {g.shopName ?? "Items"}
        </h2>
        {g.slotLabel && <span className="font-mono text-sm text-muted">{g.slotLabel}</span>}
      </div>
      {problem && (
        <Alert tone="danger" className="flex flex-col items-start gap-2">
          <span>{problem}</span>
          <Button variant="secondary" size="sm" className="h-11" onClick={onRemoveBooth}>
            Remove from basket
          </Button>
        </Alert>
      )}
      <ul className="flex flex-col divide-y divide-border">
        {g.items.map((i) => (
          <ItemRow key={i.productId} item={i} gone={gone.has(i.productId)} onQuantity={(quantity) => onQuantity(i.productId, quantity)} onRemove={() => onRemove(i.productId)} />
        ))}
      </ul>
      {g.subtotal !== null && <p className="self-end text-label tabular-nums">{`Subtotal ${formatPeso(g.subtotal)}`}</p>}
    </section>
  )
}

function ItemRow({ item: i, gone, onQuantity, onRemove }: { item: Item; gone: boolean; onQuantity: (q: number) => void; onRemove: () => void }) {
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className={cn("text-label break-words", gone && "text-muted")}>{i.name}</span>
          {gone ? <span className="text-help text-danger-ink">Not available anymore</span> : <span className="text-help text-muted tabular-nums">{formatPeso(i.unitPrice)} each</span>}
        </div>
        {!gone && <span className="flex-none text-label tabular-nums">{formatPeso(i.lineTotal)}</span>}
      </div>
      <div className="flex items-center gap-1">
        {!gone && (
          <>
            <Button type="button" variant="secondary" size="icon" aria-label={`Fewer ${i.name}`} disabled={i.quantity <= 1} onClick={() => onQuantity(i.quantity - 1)}>
              <MinusIcon aria-hidden="true" />
            </Button>
            <output className="w-10 text-center tabular-nums">{i.quantity}</output>
            <Button type="button" variant="secondary" size="icon" aria-label={`More ${i.name}`} disabled={i.quantity >= MAX_ORDER_QUANTITY} onClick={() => onQuantity(i.quantity + 1)}>
              <PlusIcon aria-hidden="true" />
            </Button>
          </>
        )}
        <Button type="button" variant="ghost" className="ml-auto" aria-label={`Remove ${i.name}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  )
}

function addressLines(a: Address) {
  return [a.recipientName, a.addressLine, a.landmark, `${a.barangay}, ${a.city}`]
}

function DeliverTo({ addresses, address, onPick, next }: { addresses: Address[]; address: Address | null; onPick: (id: string) => void; next: string }) {
  const [open, setOpen] = React.useState(false)
  const add = `/account/addresses/new?next=${encodeURIComponent(next)}`
  const name = React.useId()
  return (
    <section aria-labelledby="deliver-h" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 id="deliver-h" className="text-h3">
          Deliver to
        </h2>
        {address && addresses.length > 0 && (
          <Button variant="secondary" size="sm" className="h-11" onClick={() => setOpen(true)}>
            Change
          </Button>
        )}
      </div>
      {address ? (
        <p className="flex flex-col text-sm break-words">
          {address.label && <span className="font-semibold">{address.label}</span>}
          {addressLines(address).map((l) => (
            <span key={l}>{l}</span>
          ))}
        </p>
      ) : (
        <Button asChild className="self-start">
          <Link href={add}>Add an address</Link>
        </Button>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className={sheetMotion}>
          <SheetHeader>
            <SheetTitle>Deliver to</SheetTitle>
            <SheetDescription>The fee depends on the distance to the address.</SheetDescription>
          </SheetHeader>
          <fieldset className="flex flex-col gap-2 overflow-y-auto px-4 md:px-6">
            <legend className="sr-only">Address</legend>
            {addresses.map((a) => (
              <ChoiceCard key={a.id}>
                <input type="radio" name={name} checked={a.id === address?.id} onChange={() => (onPick(a.id), setOpen(false))} className="mt-1 size-5 accent-ink" />
                <span className="flex min-w-0 flex-col text-sm break-words">
                  <span className="font-semibold">{a.label ?? a.recipientName}</span>
                  <span className="text-muted">{`${a.addressLine}, ${a.barangay}`}</span>
                </span>
              </ChoiceCard>
            ))}
          </fieldset>
          <SheetFooter>
            <Button asChild variant="secondary" block>
              <Link href={add}>Add an address</Link>
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  )
}

// The account's mobile number, when it has none (02 P4): saved to the account.
function PhoneField({ fullName }: { fullName: string }) {
  const queryClient = useQueryClient()
  const [phone, setPhone] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  async function save() {
    const parsed = phoneSchema.safeParse(phone)
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Enter a mobile number")
    setSaving(true)
    const res = await api.PATCH("/api/me", { body: { fullName, phone: parsed.data } })
    setSaving(false)
    if (!res.data) return setError(saveError(res.error).message)
    await queryClient.invalidateQueries({ queryKey: meQueryKey })
  }
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <Field label="Your mobile number" htmlFor="checkout-phone" help="The vendor and the rider may call you about this order." error={error}>
        <InputPrefix prefix="+63">
          <Input id="checkout-phone" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} aria-invalid={Boolean(error)} onChange={(e) => (setPhone(e.target.value), setError(null))} />
        </InputPrefix>
      </Field>
      <Button variant="secondary" className="self-start" disabled={saving} onClick={save}>
        Save number
      </Button>
    </section>
  )
}

// Google first: it needs no email link, so it is the quickest way back (02 §1.1).
function SignedOut({ next }: { next: string }) {
  const { data: config } = usePublicConfig()
  const n = encodeURIComponent(next)
  return (
    <div className="mx-auto flex max-w-[420px] flex-col gap-4 py-8">
      <h1 className="text-h2">Log in or create an account to order</h1>
      <p className="text-body text-muted">Your basket stays with this page.</p>
      {config?.googleSignIn && <GoogleButton callbackURL={googleReturn(next)} />}
      <Button asChild block>
        <Link href={`/login?next=${n}`}>Log in</Link>
      </Button>
      <Button asChild block variant="secondary">
        <Link href={`/signup?for=shop&next=${n}`}>Create account</Link>
      </Button>
    </div>
  )
}
