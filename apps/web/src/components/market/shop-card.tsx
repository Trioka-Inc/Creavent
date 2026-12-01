"use client"

import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { boothPath, type ShopSummary } from "@/lib/market"
import { useBoothTakesOrders } from "@/lib/ordering"
import { cn } from "@/lib/utils"

import { ProductPhoto, SlotLabels } from "./product-tile"

// The booth number as a stall tag, the way booths are numbered at the venue (B3c).
export function StallTag({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-xs border border-border bg-surface px-2 py-0.5 shadow-sm", className)}>
      <span aria-hidden="true" className="size-1.5 flex-none rounded-pill border border-border-strong" />
      <span className="sr-only">Booth </span>
      <span className="min-w-0">
        <SlotLabels label={label} />
      </span>
    </span>
  )
}

// A shop at the market (B3c): the booth photo with its stall tag, the name,
// categories and item count. "Buy at the booth" when it sells only food, or
// its booth doesn't take orders now (read live, 00 §4). The name comes first
// in the markup, so the link reads as the shop; the photo shows first.
export function ShopCard({ slug, shop: v, coverClassName }: { slug: string; shop: ShopSummary; coverClassName?: string }) {
  const takes = useBoothTakesOrders(v.vendorProfileId)
  const count = v.itemCount
  const atBooth = count > 0 && (takes === false || v.foodOnly)
  return (
    <article aria-label={v.shopName} className="h-full min-w-0">
      <Link
        href={boothPath(slug, v.slug)}
        className="group/shop flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface text-ink no-underline transition-transform duration-120 ease-out active:scale-[0.985]"
      >
        <span className="order-2 flex min-w-0 flex-col gap-0.5 p-3 md:p-4">
          <span className="line-clamp-2 text-[16px] leading-[22px] font-semibold break-words">{v.shopName}</span>
          {v.categories.length > 0 && <span className="truncate text-sm text-muted">{v.categories.join(", ")}</span>}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            {count > 0 ? `${count} ${count === 1 ? "item" : "items"}` : `No products listed yet. Find them at ${v.slotLabel}.`}
            {atBooth && <Badge dot={false}>Buy at the booth</Badge>}
          </span>
        </span>
        <span className="relative order-1 overflow-hidden">
          <ProductPhoto src={v.cover ?? undefined} alt="" className={cn("aspect-[2/1] w-full transition-transform duration-300 ease-out group-hover/shop:scale-[1.03]", coverClassName)} />
          <StallTag label={v.slotLabel} className="absolute top-2.5 left-2.5 max-w-[calc(100%-20px)]" />
        </span>
      </Link>
    </article>
  )
}
