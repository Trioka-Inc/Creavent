"use client"

import { formatPeso, type PublicProduct } from "@creavent/shared"
import * as React from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PhotoPlaceholder } from "@/components/ui/photo-placeholder"
import { cn } from "@/lib/utils"

// Two rows on desktop, four on phones, before "See all".
const FIRST = 8

const noSubscribe = () => () => {}

// The page is cached for everyone, so "sold out" is worked out in the
// browser: the server render says not sold out, and the browser corrects it.
export function useSoldOut(until: string | null) {
  return React.useSyncExternalStore(
    noSubscribe,
    () => until !== null && Date.parse(until) > Date.now(),
    () => false
  )
}

// The vendor's listed products on /vendors/[slug] (docs/event-shop/04-build-plan-and-designs.md §2, B2).
export function VendorProducts({ products }: { products: PublicProduct[] }) {
  const [all, setAll] = React.useState(false)
  const shown = all ? products : products.slice(0, FIRST)
  return (
    <section aria-labelledby="products-h" className="flex flex-col gap-4">
      <div className="flex items-baseline gap-3">
        <h2 id="products-h" className="text-h3 md:text-h2">
          Products
        </h2>
        <span className="text-sm text-muted">{`${products.length} ${products.length === 1 ? "product" : "products"}`}</span>
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4 md:gap-x-4 md:gap-y-6">
        {shown.map((p) => (
          <ProductTile key={p.id} product={p} />
        ))}
      </ul>
      {!all && products.length > FIRST && (
        <Button type="button" variant="secondary" className="self-start max-md:w-full" onClick={() => setAll(true)}>
          {`See all ${products.length} products`}
        </Button>
      )}
    </section>
  )
}

function ProductTile({ product: p }: { product: PublicProduct }) {
  const soldOut = useSoldOut(p.soldOutUntil)
  const cover = p.photoUrls[0]
  return (
    <li className="flex min-w-0 flex-col gap-2">
      {/* Only the photo is dimmed when sold out: the text keeps full contrast (02 P3). */}
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element -- R2 addresses, already sized
        <img src={cover} alt={p.name} loading="lazy" className={cn("aspect-square w-full rounded-[10px] bg-sunken object-cover md:rounded-lg", soldOut && "opacity-50")} />
      ) : (
        <PhotoPlaceholder ratio="1/1" className="rounded-[10px] md:rounded-lg" />
      )}
      <div className="flex min-w-0 flex-col items-start gap-0.5">
        {/* In full: in B2 this page is the only public place a name shows (80 characters at most). */}
        <h3 className="w-full text-label font-semibold break-words">{p.name}</h3>
        <p className="text-sm font-semibold tabular-nums">{formatPeso(p.price)}</p>
        <p className="w-full truncate text-cap text-muted">{p.categoryName}</p>
        {soldOut && <Badge className="mt-1">Sold out today</Badge>}
      </div>
    </li>
  )
}
