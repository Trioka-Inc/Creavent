"use client"

import { formatPeso, type VendorProduct, type VendorProducts } from "@creavent/shared"
import { ArrowDownIcon, ArrowUpIcon, DotsThreeIcon, EyeIcon, EyeSlashIcon, ImageIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react"
import { useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SearchInput } from "@/components/ui/search-input"
import { Switch } from "@/components/ui/switch"
import { api } from "@/lib/api"
import { hasWords, searchWords } from "@/lib/market"
import { SoldOutWarning, waitingFor } from "@/components/vendor-orders/inbox"
import { useLiveOrders } from "@/components/vendor-orders/live"
import { DeleteProductDialog, useToggleListing } from "./listing-actions"
import { productsKey, useProducts } from "./queries"
import { TakeOrdersPanel } from "./take-orders"

type Filter = "all" | "listed" | "soldOut" | "notListed"

const filters: { key: Filter; label: string; match: (p: VendorProduct) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "listed", label: "Listed", match: (p) => p.isActive },
  { key: "soldOut", label: "Sold out today", match: (p) => p.soldOut },
  { key: "notListed", label: "Not listed", match: (p) => !p.isActive },
]

function AddButton() {
  return (
    <Button asChild>
      <Link href="/vendor/products/new">
        <PlusIcon aria-hidden="true" />
        Add a product
      </Link>
    </Button>
  )
}

// /vendor/products (docs/event-shop/02-flows-and-pages.md P2, §3.2): the
// catalog, with Sold out today, Move up and Move down, and a menu to stop
// listing, list again or delete on each row. One
// list on every width: cards on phones, table rows on desktop, so each control
// renders once.
export function ProductsPage() {
  const { data, isError } = useProducts()
  const [filter, setFilter] = React.useState<Filter>("all")
  const [moved, setMoved] = React.useState("")
  const [q, setQ] = React.useState("")
  const search = React.useRef<HTMLInputElement>(null)
  if (isError) return <Alert tone="danger">We couldn&apos;t load your products. Refresh to try again.</Alert>
  if (!data) return <p role="status" className="text-sm text-muted">Loading…</p>
  const none = data.products.length === 0
  // The search narrows the list first, and the chips count what it leaves.
  const words = searchWords(q)
  const found = data.products.filter((p) => hasWords(`${p.name} ${p.categoryName}`, words))
  const shown = found.filter(filters.find((f) => f.key === filter)!.match)
  const everything = filter === "all" && words.length === 0

  // The list turns into table rows by its own width (@min-[46rem]), not the
  // viewport: at 768 px the side menu leaves about 464 px, too narrow for them.
  return (
    <div className="@container flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-h1">Products</h1>
          {!none && <p className="text-sm text-muted">Your products show online at markets where your slot is confirmed.</p>}
        </div>
        {!none && !data.suspended && <AddButton />}
      </div>

      {none ? (
        <section className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-5 md:p-6">
          <h2 className="text-h2">List what you sell</h2>
          <p className="text-body text-muted">Add the things you sell. Customers can order them during markets where your slot is confirmed.</p>
          {!data.suspended && <AddButton />}
        </section>
      ) : (
        <>
          <SearchInput
            ref={search}
            id="product-search"
            aria-label="Search your products"
            placeholder="Search your products"
            autoComplete="off"
            enterKeyHint="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="md:w-80"
          />
          <p role="status" className="sr-only">
            {words.length > 0 && `${shown.length} ${shown.length === 1 ? "product" : "products"} found`}
          </p>
          <div role="group" aria-label="Show" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
            {filters.map((f) => (
              <Chip key={f.key} pressed={filter === f.key} count={found.filter(f.match).length} onClick={() => setFilter(f.key)}>
                {f.label}
              </Chip>
            ))}
          </div>

          {shown.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border-strong p-8 text-center text-sm text-muted">
              <p className="max-w-full break-words">{words.length > 0 ? `No products match “${q.trim()}”.` : "No products here."}</p>
              {words.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setQ("")
                    search.current?.focus()
                  }}
                >
                  Clear search
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3 @min-[46rem]:gap-0 @min-[46rem]:overflow-hidden @min-[46rem]:rounded-lg @min-[46rem]:border @min-[46rem]:border-border @min-[46rem]:bg-surface">
              <div aria-hidden="true" className="hidden items-center gap-3 bg-sunken px-4 py-2.5 text-sm font-medium text-muted @min-[46rem]:flex">
                <span className="w-24">Order</span>
                <span className="w-14">Photo</span>
                <span className="min-w-0 flex-1">Name</span>
                <span className="w-24 text-right">Price</span>
                <span className="w-36">Status</span>
                <span className="w-28">Sold out today</span>
                <span className="w-11" />
              </div>
              <ul className="flex flex-col gap-3 @min-[46rem]:gap-0 @min-[46rem]:divide-y @min-[46rem]:divide-border">
                {shown.map((p, i) => (
                  <li key={p.id}>
                    <ProductRow product={p} catalog={data} neighbourId={(shown[i + 1] ?? shown[i - 1])?.id} canMove={everything} onMoved={setMoved} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* A move swaps neighbours in the whole list, so it needs every product on screen. */}
          {!everything && shown.length > 0 && <p className="text-sm text-muted">{words.length > 0 ? "Clear the search to change the order." : "Show all to change the order."}</p>}
          <p role="status" className="sr-only">
            {moved}
          </p>
        </>
      )}
      <TakeOrdersPanel catalog={data} />
    </div>
  )
}

// Listed or Not listed, Sold out today, and Buy at the booth (02 §4.4).
export function ProductBadges({ product: p, buyAtBooth }: { product: VendorProduct; buyAtBooth: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {p.isActive ? <Badge tone="success">Listed</Badge> : <Badge>Not listed</Badge>}
      {p.soldOut && <Badge>Sold out today</Badge>}
      {buyAtBooth && <Badge dot={false}>Buy at the booth</Badge>}
    </div>
  )
}

// neighbourId: the next product on screen, or the one before.
function ProductRow({ product: p, catalog, neighbourId, canMove, onMoved }: { product: VendorProduct; catalog: VendorProducts; neighbourId: string | undefined; canMove: boolean; onMoved: (text: string) => void }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = React.useState(false)
  const listing = useToggleListing(p)
  const [deleting, setDeleting] = React.useState(false)
  const nameId = React.useId()
  const switchId = React.useId()
  const ids = catalog.products.map((x) => x.id)
  const index = ids.indexOf(p.id)
  const locked = catalog.suspended || busy || listing.pending
  const buyAtBooth = p.notOrderableReason === "category_excluded" || Boolean(catalog.categories.find((c) => c.id === p.categoryId)?.buyAtBooth)
  const cover = p.photos[0]
  // The warning stays on the row until no new order holds the product (02 P2).
  const waiting = waitingFor(useLiveOrders()?.inbox, p.id)

  async function setSoldOut(soldOut: boolean) {
    setBusy(true)
    const res = await api.PUT("/api/vendor/products/{id}/sold-out", { params: { path: { id: p.id } }, body: { soldOut } })
    setBusy(false)
    if (!res.data) return toast.error(saveError(res.error).message)
    const updated = res.data.product
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, products: old.products.map((x) => (x.id === updated.id ? updated : x)) })
    toast.success(soldOut ? `${p.name} is sold out until the end of today.` : `${p.name} can be ordered again.`)
  }

  // Move up and Move down swap the product with its neighbour (02 P2).
  async function move(by: -1 | 1) {
    const next = [...ids]
    next.splice(index, 1)
    next.splice(index + by, 0, p.id)
    setBusy(true)
    const res = await api.PUT("/api/vendor/products/sort", { body: { productIds: next } })
    setBusy(false)
    if (!res.data) return toast.error(saveError(res.error).message)
    queryClient.setQueryData(productsKey, res.data)
    onMoved(`${p.name} moved to ${index + by + 1} of ${ids.length}.`)
    // Reordering moves this row's buttons in the page, which drops focus:
    // give it back to the same button, or its neighbour at the ends.
    requestAnimationFrame(() => {
      const same = document.getElementById(`${p.id}-${by < 0 ? "up" : "down"}`) as HTMLButtonElement | null
      ;(same && !same.disabled ? same : document.getElementById(`${p.id}-${by < 0 ? "down" : "up"}`))?.focus()
    })
  }

  // Closing the delete dialog returns the keyboard to this row. After a delete
  // it stays where the list was, or goes to the search.
  function focusOnClose(deleted: boolean) {
    if (!deleted) return `${p.id}-actions`
    return neighbourId ? `${neighbourId}-actions` : "product-search"
  }

  return (
    <article
      aria-labelledby={nameId}
      className="relative flex flex-wrap items-start rounded-lg border border-border bg-surface p-4 @min-[46rem]:flex-nowrap @min-[46rem]:items-center @min-[46rem]:gap-3 @min-[46rem]:rounded-none @min-[46rem]:border-0 @min-[46rem]:px-4 @min-[46rem]:py-3"
    >
      <div className="order-2 flex gap-1 border-t border-border pt-3 @min-[46rem]:order-none @min-[46rem]:w-24 @min-[46rem]:border-0 @min-[46rem]:pt-0">
        <Button id={`${p.id}-up`} type="button" variant="secondary" size="icon" aria-label={`Move ${p.name} up`} disabled={locked || !canMove || index <= 0} onClick={() => move(-1)} className="relative z-10">
          <ArrowUpIcon aria-hidden="true" />
        </Button>
        <Button id={`${p.id}-down`} type="button" variant="secondary" size="icon" aria-label={`Move ${p.name} down`} disabled={locked || !canMove || index >= ids.length - 1} onClick={() => move(1)} className="relative z-10">
          <ArrowDownIcon aria-hidden="true" />
        </Button>
      </div>

      <div className="mr-3 grid size-14 flex-none place-items-center overflow-hidden rounded-md bg-sunken text-subtle @min-[46rem]:mr-0">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- R2 addresses, already sized
          <img src={cover.url} alt={p.name} className="size-full object-cover" loading="lazy" />
        ) : (
          <ImageIcon aria-hidden="true" className="size-6" />
        )}
      </div>

      <div className="flex min-w-0 flex-1 basis-[calc(100%-4.25rem)] flex-col gap-1.5 pb-3 @min-[46rem]:contents">
        <div className="flex min-w-0 flex-col gap-0.5 pr-10 @min-[46rem]:flex-1 @min-[46rem]:pr-0">
          <Link id={nameId} href={`/vendor/products/${p.id}`} className="line-clamp-2 text-label font-semibold break-words after:absolute after:inset-0 after:rounded-lg hover:underline @min-[46rem]:after:rounded-none">
            {p.name}
          </Link>
          <p className="truncate text-cap text-muted">{p.categoryName}</p>
        </div>
        <p className="text-sm font-semibold tabular-nums @min-[46rem]:w-24 @min-[46rem]:text-right">{formatPeso(p.price)}</p>
        <div className="@min-[46rem]:w-36">
          <ProductBadges product={p} buyAtBooth={buyAtBooth} />
        </div>
      </div>

      <div className="order-1 flex min-h-11 flex-1 basis-[60%] items-center gap-3 border-t border-border pt-3 @min-[46rem]:order-none @min-[46rem]:w-28 @min-[46rem]:flex-none @min-[46rem]:basis-auto @min-[46rem]:border-0 @min-[46rem]:pt-0">
        <Switch id={switchId} aria-label={`Sold out today: ${p.name}`} checked={p.soldOut} disabled={locked} onCheckedChange={setSoldOut} className="relative z-10" />
        {/* The table's column heading says it there. */}
        <label htmlFor={switchId} className="relative z-10 text-sm @min-[46rem]:sr-only">
          Sold out today
        </label>
      </div>
      {/* The corner of the card on phones, the last column of the table. */}
      <div className="absolute top-2 right-2 z-10 @min-[46rem]:static @min-[46rem]:w-11 @min-[46rem]:flex-none">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button id={`${p.id}-actions`} type="button" variant="ghost" size="icon" aria-label={`Actions for ${p.name}`} disabled={catalog.suspended}>
              <DotsThreeIcon aria-hidden="true" weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem disabled={locked} onSelect={listing.toggle}>
              {p.isActive ? <EyeSlashIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
              {p.isActive ? "Stop listing" : "List again"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={locked} onSelect={() => setDeleting(true)}>
              <TrashIcon aria-hidden="true" />
              Delete product
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DeleteProductDialog product={p} open={deleting} onOpenChange={setDeleting} focusOnClose={focusOnClose} />
      </div>
      {p.soldOut && waiting > 0 && (
        <div className="relative z-10 order-3 mt-3 basis-full @min-[46rem]:mt-0 @min-[46rem]:mb-1">
          <SoldOutWarning name={p.name} count={waiting} />
        </div>
      )}
    </article>
  )
}
