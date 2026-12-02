import { formatPeso, type VendorOrder } from "@creavent/shared"
import { ImageIcon } from "@phosphor-icons/react"

import { cn } from "@/lib/utils"

// The items of an order with their photos and quantities, on the alert, the
// cards and the order page.
// struck: a booth that left the order (05 §7.2).
export function OrderItems({ items, prices = false, struck = false, className }: { items: VendorOrder["items"]; prices?: boolean; struck?: boolean; className?: string }) {
  return (
    <ul className={cn("flex flex-col gap-2", className)}>
      {items.map((i) => (
        <li key={i.productId} className="flex min-w-0 items-center gap-3">
          <div className="grid size-12 flex-none place-items-center overflow-hidden rounded-md bg-sunken text-subtle">
            {i.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- R2 addresses, already sized
              <img src={i.photoUrl} alt="" className="size-full object-cover" loading="lazy" />
            ) : (
              <ImageIcon aria-hidden="true" className="size-5" />
            )}
          </div>
          <span className={cn("min-w-0 flex-1 text-sm break-words", struck && "text-muted line-through")}>{i.name}</span>
          <span className="flex-none text-sm text-muted tabular-nums">× {i.quantity}</span>
          {prices && <span className={cn("flex-none text-right text-sm whitespace-nowrap tabular-nums", struck && "text-muted line-through")}>{formatPeso(i.lineTotal)}</span>}
        </li>
      ))}
    </ul>
  )
}

// "For Ana · Buhangin, Davao City": never the full address (Glenn, 2026-11-29).
export function recipientLine(o: VendorOrder, separator = " · ") {
  const place = [o.dropoffBarangay, o.dropoffCity].filter(Boolean).join(", ")
  return o.recipientFirstName ? `For ${o.recipientFirstName}${place ? `${separator}${place}` : ""}` : place
}
