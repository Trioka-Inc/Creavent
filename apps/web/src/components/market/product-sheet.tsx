"use client"

import { formatPeso, type MarketProduct } from "@creavent/shared"
import { CaretLeftIcon, CaretRightIcon, XIcon } from "@phosphor-icons/react"
import { Dialog as DialogPrimitive } from "radix-ui"
import * as React from "react"

import { useSoldOut } from "@/components/public/vendor-products"
import { Tag } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { AddToBasket, type Booth } from "@/components/ordering/booth-ordering"

import { ProductPhoto, ProductTags } from "./product-tile"

// The product sheet (docs/event-shop/02 §3.2): a bottom sheet on phones and a
// centered dialog from 760 px, one element either way. It slides up with
// --ease-drawer in 200 ms and leaves faster (02 §3.7); with reduced motion
// it only fades in.
// returnFocus: the sheet has no Radix trigger, so the caller says where focus goes on close.
export function ProductSheet({ product, booth, onClose, returnFocus }: { product: MarketProduct | null; booth?: Booth; onClose: () => void; returnFocus: () => void }) {
  // Keeps showing the product while the sheet animates out.
  const [last, setLast] = React.useState(product)
  const content = React.useRef<HTMLDivElement>(null)
  if (product && product !== last) setLast(product)
  return (
    <DialogPrimitive.Root open={product !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim data-open:animate-in data-open:fade-in-0 data-open:duration-200 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-150 motion-reduce:transition-opacity motion-reduce:starting:opacity-0" />
        <DialogPrimitive.Content
          ref={content}
          aria-describedby={undefined}
          // The sheet takes focus, not its Close button, so no focus ring shows
          // before anyone has used a key. Tab still starts inside it.
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            content.current?.focus()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            returnFocus()
          }}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-surface text-ink shadow-lg outline-none",
            "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[90dvh] max-md:rounded-t-xl",
            "md:top-1/2 md:left-1/2 md:max-h-[min(760px,calc(100dvh-4rem))] md:w-[min(560px,calc(100vw-4rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl",
            "data-open:animate-in data-open:duration-200 data-open:ease-(--ease-drawer) data-closed:animate-out data-closed:duration-150 data-closed:ease-(--ease-out)",
            "max-md:data-open:slide-in-from-bottom-[100%] max-md:data-closed:slide-out-to-bottom-[100%]",
            "md:data-open:fade-in-0 md:data-open:zoom-in-95 md:data-closed:fade-out-0 md:data-closed:zoom-out-95",
            // Reduced motion: the global rule drops the slide, so it fades in instead (02 §3.7).
            "motion-reduce:transition-opacity motion-reduce:duration-200 motion-reduce:starting:opacity-0"
          )}
        >
          <div className="relative flex h-12 flex-none items-center justify-end px-2">
            <span aria-hidden="true" className="absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-pill bg-border md:hidden" />
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon">
                <XIcon aria-hidden="true" className="size-5" />
                <span className="sr-only">Close</span>
              </Button>
            </DialogPrimitive.Close>
          </div>
          {last && <Details product={last} booth={booth} onAdded={onClose} />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Details({ product: p, booth, onAdded }: { product: MarketProduct; booth?: Booth; onAdded: () => void }) {
  const soldOut = useSoldOut(p.soldOutUntil)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-6 md:pb-6">
      {p.photoUrls.length > 0 && <Photos key={p.id} urls={p.photoUrls} name={p.name} dimmed={soldOut} />}
      <div className="flex flex-col gap-2">
        <DialogPrimitive.Title className="text-h2 break-words">{p.name}</DialogPrimitive.Title>
        <p className="text-price tabular-nums">{formatPeso(p.price)}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag>{p.categoryName}</Tag>
          <ProductTags product={p} soldOut={soldOut} vendorProfileId={booth?.vendorProfileId} />
        </div>
      </div>
      {p.description && <p className="whitespace-pre-line text-pretty break-words">{p.description}</p>}
      {booth && <AddToBasket product={p} booth={booth} onAdded={onAdded} />}
    </div>
  )
}

// Looks disabled but keeps focus, so a keyboard user at the last photo isn't
// dropped to the page (aria-disabled instead of disabled).
const unavailable = "aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-sunken aria-disabled:text-subtle aria-disabled:active:scale-100"

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

// Swipe through the photos (native scroll snap), or use Previous and Next
// for anyone who can't swipe (WCAG 2.5.1, 02 §3.2).
function Photos({ urls, name, dimmed }: { urls: string[]; name: string; dimmed: boolean }) {
  const list = React.useRef<HTMLUListElement>(null)
  const [index, setIndex] = React.useState(0)
  const go = (to: number) => {
    const el = list.current
    setIndex(to)
    el?.scrollTo?.({ left: to * el.clientWidth, behavior: reduceMotion() ? "auto" : "smooth" })
  }
  return (
    <div className="flex flex-col gap-2">
      <ul
        ref={list}
        aria-label="Photos"
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {urls.map((url, i) => (
          <li key={url} className="w-full flex-none snap-center">
            <ProductPhoto src={url} alt={`${name}, photo ${i + 1} of ${urls.length}`} lazy={i > 0} className={cn("aspect-square w-full md:aspect-[4/3]", dimmed && "opacity-50")} />
          </li>
        ))}
      </ul>
      {urls.length > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button type="button" variant="secondary" size="icon" aria-label="Previous photo" aria-disabled={index === 0} onClick={() => index > 0 && go(index - 1)} className={unavailable}>
            <CaretLeftIcon aria-hidden="true" className="size-5" />
          </Button>
          <p aria-live="polite" className="text-sm text-muted tabular-nums">{`Photo ${index + 1} of ${urls.length}`}</p>
          <Button type="button" variant="secondary" size="icon" aria-label="Next photo" aria-disabled={index === urls.length - 1} onClick={() => index < urls.length - 1 && go(index + 1)} className={unavailable}>
            <CaretRightIcon aria-hidden="true" className="size-5" />
          </Button>
        </div>
      )}
    </div>
  )
}
