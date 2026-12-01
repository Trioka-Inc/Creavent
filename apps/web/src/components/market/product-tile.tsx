"use client"

import { formatPeso, type MarketProduct } from "@creavent/shared"
import { ImageIcon } from "@phosphor-icons/react"
import * as React from "react"

import { useSoldOut } from "@/components/public/vendor-products"
import { useBoothTakesOrders } from "@/lib/ordering"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

// "Sold out today" (checked live: the page is cached) and "Buy at the booth"
// for food, and for every product of a booth that doesn't take orders now,
// read live like the ordering banner (docs/event-shop/02 §4.4, 00 §4).
export function ProductTags({ product: p, soldOut, vendorProfileId, className }: { product: MarketProduct; soldOut: boolean; vendorProfileId?: string; className?: string }) {
  const takes = useBoothTakesOrders(vendorProfileId)
  const atBooth = !p.orderableCategory || takes === false
  if (!soldOut && !atBooth) return null
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {soldOut && <Badge>Sold out today</Badge>}
      {atBooth && <Badge dot={false}>Buy at the booth</Badge>}
    </span>
  )
}

// "Booth A-01, A-02": each slot number stays whole when the line wraps.
export function SlotLabels({ label }: { label: string }) {
  return label.split(", ").map((l, i) => (
    <React.Fragment key={l}>
      {i > 0 && ", "}
      <span className="font-mono text-mono whitespace-nowrap text-ink">{l}</span>
    </React.Fragment>
  ))
}

// A product photo, or the placeholder when there is none or it fails to
// load (a blocked or dropped connection). The ref catches a failure from
// before the page came alive.
export function ProductPhoto({ src, alt, className, lazy = true }: { src: string | undefined; alt: string; className?: string; lazy?: boolean }) {
  const [broken, setBroken] = React.useState(false)
  if (!src || broken) {
    return (
      <span role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} className={cn("grid place-items-center bg-sunken text-subtle", className)}>
        <ImageIcon aria-hidden="true" className="size-8" />
      </span>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- R2 addresses, stored at most 800 px wide as WebP
    <img
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0) setBroken(true)
      }}
      src={src}
      alt={alt}
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      onError={() => setBroken(true)}
      className={cn("bg-sunken object-cover", className)}
    />
  )
}

// The inside of a product tile (02 P3): the square photo, its space kept
// while it loads on a slow connection, the name, the price and the tags.
// The caller makes it a link or a button, so the name is its label and the
// photo is decorative.
// With shopName (the market's Items view, B3c), the shop it's from.
export function ProductTileBody({ product: p, vendorProfileId, shopName }: { product: MarketProduct; vendorProfileId?: string; shopName?: string }) {
  const soldOut = useSoldOut(p.soldOutUntil)
  const cover = p.photoUrls[0]
  return (
    <>
      <ProductPhoto src={cover} alt="" className={cn("aspect-square w-full rounded-[10px]", soldOut && "opacity-50")} />
      <span className="flex min-w-0 flex-col items-start gap-0.5">
        {/* Only the photo dims when sold out: the text keeps full contrast (02 P3). */}
        <span className="line-clamp-2 w-full text-label font-semibold break-words">{p.name}</span>
        <span className="text-sm font-semibold tabular-nums">{formatPeso(p.price)}</span>
        {shopName && <span className="w-full truncate text-cap text-muted">{shopName}</span>}
        <ProductTags product={p} soldOut={soldOut} vendorProfileId={vendorProfileId} className="mt-1" />
      </span>
    </>
  )
}

export const tileAction = "flex w-full flex-col gap-2 rounded-[10px] text-left text-ink no-underline transition-transform duration-120 ease-out active:scale-[0.97]"
