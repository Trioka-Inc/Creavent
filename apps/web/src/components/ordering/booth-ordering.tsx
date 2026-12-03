"use client"

import { formatPeso, MAX_ORDER_QUANTITY, type MarketProduct, type OrderQuote } from "@creavent/shared"
import { MinusIcon, PlusIcon } from "@phosphor-icons/react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { useSoldOut } from "@/components/public/vendor-products"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { addToBasket, basketLines, basketQuery, useBasket } from "@/lib/basket"
import { marketPath } from "@/lib/market"
import { useBoothTakesOrders, useMarketOrdering } from "@/lib/ordering"
import { useMe } from "@/lib/queries"
import { cn } from "@/lib/utils"

export type Booth = { eventSlug: string; vendorSlug: string; vendorProfileId: string; shopName: string }

// The ordering banner on the market and booth pages (02 P3), read live.
// Its space is kept while it loads, so nothing under it jumps.
export function OrderingBanner() {
  const { banner } = useMarketOrdering()
  if (!banner) return <div aria-hidden="true" className="h-11" />
  return <Alert tone={banner.tone}>{banner.text}</Alert>
}

// The quantity stepper and Add to basket in the product sheet (02 P3, P5),
// or why the product can't be added.
export function AddToBasket({ product: p, booth, onAdded }: { product: MarketProduct; booth: Booth; onAdded: () => void }) {
  const { banner, status } = useMarketOrdering()
  const takes = useBoothTakesOrders(booth.vendorProfileId)
  const soldOut = useSoldOut(p.soldOutUntil)
  const basket = useBasket()
  const [quantity, setQuantity] = React.useState(1)
  const [asking, setAsking] = React.useState(false)
  const qtyId = React.useId()

  // Food and booths not taking orders show "Buy at the booth"; sold out shows its badge. No button for either.
  if (!p.orderableCategory || takes === false || soldOut) return null
  if (!banner || takes === null) return <div aria-hidden="true" className="h-12" />
  if (!banner.open) {
    return (
      <Button block disabled className="h-12">
        {banner.text.split(". ")[0]!.replace(/\.$/, "")}
      </Button>
    )
  }

  function add(replace = false) {
    const { eventSlug, ...shop } = booth
    const result = addToBasket({ eventSlug, eventName: status?.eventName ?? null }, shop, { productId: p.id, name: p.name, price: p.price }, quantity, { replace })
    if (result === "other_market") return setAsking(true)
    setAsking(false)
    toast.success("Added to your basket.", { position: "top-center" })
    onAdded()
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span id={qtyId} className="text-label">
          Quantity
        </span>
        <div role="group" aria-labelledby={qtyId} className="flex items-center gap-1">
          <Button type="button" variant="secondary" size="icon" aria-label="Fewer" disabled={quantity <= 1} onClick={() => setQuantity((q) => q - 1)}>
            <MinusIcon aria-hidden="true" />
          </Button>
          <output aria-live="polite" className="w-10 text-center text-h3 tabular-nums">
            {quantity}
          </output>
          <Button type="button" variant="secondary" size="icon" aria-label="More" disabled={quantity >= MAX_ORDER_QUANTITY} onClick={() => setQuantity((q) => q + 1)}>
            <PlusIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      <Button block className="h-12" onClick={() => add()}>
        Add to basket
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Start a new basket?</DialogTitle>
          <DialogDescription>{`Your basket from ${basket?.eventName ?? "another market"} will be cleared.`}</DialogDescription>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              Keep my basket
            </Button>
            <Button onClick={() => add(true)}>Start a new basket</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function useDefaultAddress(enabled: boolean) {
  return useQuery({
    queryKey: ["addresses"],
    enabled,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/me/addresses")
      if (!data) throw new Error(`GET /api/me/addresses failed with ${response.status}`)
      return data.addresses
    },
    select: (addresses) => addresses.find((a) => a.isDefault) ?? addresses[0] ?? null,
  })
}

// The one delivery fee to an address, whatever the booths (05 §6.1).
export function useDeliveryQuote(slug: string, addressId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["quote", slug, addressId],
    enabled: enabled && Boolean(addressId),
    queryFn: async (): Promise<OrderQuote> => {
      const { data, error, response } = await api.POST("/api/events/{slug}/orders/quote", { params: { path: { slug } }, body: { addressId: addressId! } })
      if (!data) throw Object.assign(new Error(`quote failed with ${response.status}`), { body: error })
      return data
    },
  })
}

// "5 items from 3 booths · ₱2,400 + ₱80 delivery · 6.2 km" with Review order
// (02 P5, §3.2; 05 §7.1), on the market page and every booth page: a bar
// fixed to the bottom on phones and a summary card from 760 px, one element
// either way, its items grouped by booth. The exact fee needs a signed-in
// consumer's default address; until then it says "delivery from ₱50". On the
// market page (`floating`) the card sits at the bottom right; on a booth page,
// in the column beside the products.
export function BasketBar({ eventSlug, floating = false }: { eventSlug: string; floating?: boolean }) {
  const basket = useBasket()
  const { status, banner } = useMarketOrdering()
  const { data: me } = useMe()
  const { data: address } = useDefaultAddress(Boolean(me))
  const quote = useDeliveryQuote(eventSlug, address?.id, Boolean(banner?.open))
  if (!basket || basket.eventSlug !== eventSlug) return null
  const items = basket.booths.flatMap((b) => b.items)
  const count = items.reduce((n, i) => n + i.quantity, 0)
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0)
  const d = quote.data?.delivery
  const delivery = d
    ? d.inRange
      ? ` + ${formatPeso(d.fee!)} delivery · ${d.distanceKm} km`
      : null
    : status?.deliveryFeeFrom
      ? ` + delivery from ${formatPeso(status.deliveryFeeFrom)}`
      : " + delivery"
  const booths = basket.booths.length > 1 ? ` from ${basket.booths.length} booths` : ""
  const summary = `${count} ${count === 1 ? "item" : "items"}${booths} · ${formatPeso(subtotal)}${delivery ?? ""}`

  return (
    <>
    {/* On the market page nothing else makes room for the bar fixed at the bottom on phones. */}
    {floating && <div aria-hidden="true" className="h-24 md:hidden" />}
    <aside
      aria-label="Your basket"
      data-basket
      className={cn(
        "z-20 flex flex-col gap-3 bg-surface",
        "max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:border-t max-md:border-border max-md:px-4 max-md:pt-3 max-md:pb-[max(1.25rem,env(safe-area-inset-bottom))] max-md:shadow-up max-md:animate-sheet",
        "md:rounded-lg md:border md:border-border md:p-5 md:shadow-md",
        floating ? "md:fixed md:right-6 md:bottom-6 md:w-[320px]" : "md:sticky md:top-6"
      )}
    >
      <h2 className="text-h3 max-md:sr-only">Your basket</h2>
      {/* Capped, so with many lines Review order stays on screen while the card sticks. */}
      <ul className="flex flex-col gap-3 text-sm max-md:hidden md:max-h-[40dvh] md:overflow-y-auto">
        {basket.booths.map((b) => (
          <li key={b.vendorProfileId} className="flex flex-col gap-1">
            <p id={`basket-${b.vendorProfileId}`} className="text-label break-words">
              {b.shopName}
            </p>
            <ul aria-labelledby={`basket-${b.vendorProfileId}`} className="flex flex-col gap-1">
              {b.items.map((i) => (
                <li key={i.productId} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">
                    {i.name} <span className="text-muted tabular-nums">× {i.quantity}</span>
                  </span>
                  <span className="flex-none tabular-nums">{formatPeso(i.price * i.quantity)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3 md:flex-col md:items-stretch">
        <p className="min-w-0 flex-1 text-sm tabular-nums">
          <span className="font-semibold">{summary}</span>
          {d && !d.inRange && <span className="block text-warning-ink">Too far for delivery from this market.</span>}
        </p>
        <Button asChild className="max-md:flex-none">
          <Link href={`${marketPath(eventSlug)}/checkout?${basketQuery(basketLines(basket))}`}>Review order</Link>
        </Button>
      </div>
    </aside>
    </>
  )
}
