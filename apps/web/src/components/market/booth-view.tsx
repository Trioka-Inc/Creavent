"use client"

import type { MarketVendor, PublicEvent } from "@creavent/shared"
import { ArrowLeftIcon } from "@phosphor-icons/react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import * as React from "react"

import { CopyLinkButton } from "@/components/public/copy-link-button"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Tag } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { BasketBar, OrderingBanner } from "@/components/ordering/booth-ordering"
import { useBasket } from "@/lib/basket"
import { marketPath } from "@/lib/market"
import { MarketOrdering } from "@/lib/ordering"
import { initialsOf } from "@/lib/shell-user"
import { cn } from "@/lib/utils"

import { ProductSheet } from "./product-sheet"
import { ProductPhoto, ProductTileBody, tileAction } from "./product-tile"
import { StallTag } from "./shop-card"
import { useViewCount } from "./view-count"

// /events/[slug]/shop/[vendorSlug]: a vendor's booth at this market
// (docs/event-shop/02 P3, §3.2). ?product=<id> opens that product, so a tile on
// the market page and a shared link land on it.
export function BoothView({ event: e, vendor: v }: { event: Pick<PublicEvent, "slug" | "name" | "status">; vendor: MarketVendor | null }) {
  const params = useSearchParams()
  const [openId, setOpenId] = React.useState(() => params.get("product"))
  const grid = React.useRef<HTMLUListElement>(null)
  // The product whose sheet opened last, so closing it gives focus back to
  // its tile, also when the market page's tile opened it through the link.
  const shown = React.useRef(openId)
  const open = v?.products.find((p) => p.id === openId) ?? null
  const basket = useBasket()
  useViewCount(e.slug, open?.id ?? null)

  // Replace, not push: Back leaves the booth rather than stepping through products.
  function show(id: string | null) {
    if (id) shown.current = id
    setOpenId(id)
    const url = new URL(window.location.href)
    if (id) url.searchParams.set("product", id)
    else url.searchParams.delete("product")
    window.history.replaceState(window.history.state, "", url)
  }

  if (!v) {
    return (
      <div className="flex max-w-[560px] flex-col items-start gap-4 py-8">
        <h1 className="text-h1">This booth isn&apos;t at this market.</h1>
        <p className="text-body-lg">The vendor may have left this market. See who&apos;s selling there now.</p>
        <Button asChild>
          <Link href={marketPath(e.slug)}>{`Shop ${e.name}`}</Link>
        </Button>
      </div>
    )
  }

  const booth = { eventSlug: e.slug, vendorSlug: v.slug, vendorProfileId: v.vendorProfileId, shopName: v.shopName }
  // With a basket here, the products share the row with the basket card from 760 px (02 §3.2).
  const basketHere = basket?.eventSlug === e.slug && basket.vendorSlug === v.slug
  return (
    <MarketOrdering slug={e.slug}>
    <article className={cn("flex flex-col gap-6 md:gap-8", basketHere && "max-md:pb-24")}>
      <div className="flex flex-col gap-3">
        <Link href={marketPath(e.slug)} className="-ml-1 inline-flex min-h-11 items-center gap-1.5 self-start px-1 text-label text-muted no-underline hover:text-ink">
          <ArrowLeftIcon aria-hidden="true" className="size-5" />
          {e.name}
        </Link>
        {/* From 760 px the cover sits beside the name, so it's never stretched past its 800 px photo. */}
        <header className={cn("flex flex-col gap-4", v.avatarUrl && "md:grid md:grid-cols-[400px_minmax(0,1fr)] md:items-center md:gap-8")}>
          {/* The booth photo (the shop's avatar) as a cover, loaded first: it's at the top (B3c). */}
          {v.avatarUrl && <ProductPhoto src={v.avatarUrl} alt="" lazy={false} className="aspect-[2/1] w-full rounded-xl md:aspect-[3/2]" />}
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex items-center gap-4">
              {!v.avatarUrl && (
                <Avatar size="lg" className="md:size-22 md:text-[28px]">
                  <AvatarFallback>{initialsOf(v.shopName)}</AvatarFallback>
                </Avatar>
              )}
              <h1 className="min-w-0 text-h1 text-balance break-words">{v.shopName}</h1>
            </div>
            {/* The booth number as a stall tag, then what they sell. */}
            <ul className="flex flex-wrap items-center gap-1.5">
              <li className="max-w-full">
                <StallTag label={v.slotLabel} />
              </li>
              {v.categories.map((c) => (
                <li key={c}>
                  <Tag>{c}</Tag>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3 max-md:[&>*]:flex-1 md:self-start">
              <Button asChild variant="secondary">
                <Link href={`/vendors/${v.slug}`}>See their page</Link>
              </Button>
              <CopyLinkButton block={false} />
            </div>
          </div>
        </header>
      </div>
      {e.status === "announced" && <OrderingBanner />}

      <div className={cn("flex flex-col gap-6", basketHere && "md:grid md:grid-cols-[minmax(0,1fr)_300px] md:items-start md:gap-8")}>
      {v.products.length === 0 ? (
        <p className="rounded-lg bg-sunken p-5">{`${v.shopName} hasn't listed products yet. Find them at ${v.slotLabel}.`}</p>
      ) : (
        <section aria-labelledby="booth-products-h" className="flex flex-col gap-4">
          <h2 id="booth-products-h" className="text-h3 md:text-h2">
            {`${v.products.length} ${v.products.length === 1 ? "product" : "products"}`}
          </h2>
          <ul ref={grid} className={cn("grid grid-cols-2 gap-x-3 gap-y-5 md:gap-x-4 md:gap-y-6", basketHere ? "md:grid-cols-3" : "md:grid-cols-4")}>
            {v.products.map((p) => (
              <li key={p.id} className="min-w-0">
                <button type="button" data-product-id={p.id} onClick={() => show(p.id)} className={tileAction}>
                  <ProductTileBody product={p} vendorProfileId={v.vendorProfileId} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <BasketBar booth={booth} />
      </div>

      <ProductSheet product={open} booth={booth} onClose={() => show(null)} returnFocus={() => grid.current?.querySelector<HTMLElement>(`[data-product-id="${shown.current}"]`)?.focus()} />
    </article>
    </MarketOrdering>
  )
}
