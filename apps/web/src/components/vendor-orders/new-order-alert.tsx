"use client"

import { formatPeso, type VendorOrder } from "@creavent/shared"
import { Dialog as DialogPrimitive } from "radix-ui"
import * as React from "react"

import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { clockTime, formatLeft } from "@/lib/server-clock"
import { cn } from "@/lib/utils"
import { OrderItems, recipientLine } from "./order-items"

export const UNDO_SECONDS = 10

// setAsideUntil: the pay_by the server will set, worked out before the accept is sent (01 §5.5).
type Held = { order: VendorOrder; until: number; setAsideUntil: number; error?: string; sending?: boolean }

// The full-screen new-order alert and the "Order accepted" confirmation
// (docs/event-shop/02-flows-and-pages.md P6, §3.2, §3.7; 03 §8.1). One frame:
// it slides up over any vendor page and closes faster than it opens; Accept
// turns it into the confirmation with a 200 ms crossfade in place. A solid
// background on phones, so the page under it can't be mistaken for it. With
// reduced motion it only fades.
export function NewOrderAlert({
  order,
  position,
  held,
  serverNow,
  onAccept,
  onDecline,
  onNotNow,
  onUndo,
  onClose,
}: {
  order: VendorOrder | null
  position: { index: number; total: number }
  held: Held | null
  serverNow: number
  onAccept: (o: VendorOrder) => void
  onDecline: (o: VendorOrder) => void
  onNotNow: () => void
  onUndo: () => void
  onClose: () => void
}) {
  const heading = React.useRef<HTMLHeadingElement>(null)
  // Where focus was when the alert opened over the page, given back when it closes (02 P6).
  const returnTo = React.useRef<HTMLElement | null>(null)
  const showing = held ? `held-${held.order.id}-${held.error ? "error" : "count"}` : order ? `alert-${order.id}` : null
  // Each dialog takes focus on its heading, since it covers the page (02 §3.6).
  React.useEffect(() => {
    if (showing) heading.current?.focus()
  }, [showing])

  return (
    <DialogPrimitive.Root open={Boolean(held || order)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 hidden bg-scrim duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-150 md:block" />
        <DialogPrimitive.Content
          role="alertdialog"
          aria-modal="true"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
            heading.current?.focus()
          }}
          onCloseAutoFocus={(e) => {
            if (!returnTo.current?.isConnected) return
            e.preventDefault()
            returnTo.current.focus()
          }}
          onEscapeKeyDown={(e) => {
            // Escape is Not now on the alert; the confirmation only closes with Undo or its count.
            if (held) e.preventDefault()
            else onNotNow()
          }}
          onPointerDownOutside={(e) => e.preventDefault()}
          className={cn(
            "fixed inset-0 z-50 flex flex-col bg-surface text-ink outline-none",
            "md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[min(720px,90dvh)] md:w-[480px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:shadow-lg",
            "ease-(--ease-drawer) data-open:animate-in data-open:slide-in-from-bottom data-open:duration-200 md:data-open:fade-in-0 md:data-open:slide-in-from-bottom-4",
            "data-closed:animate-out data-closed:slide-out-to-bottom data-closed:duration-150 md:data-closed:fade-out-0 md:data-closed:slide-out-to-bottom-4",
            "motion-reduce:data-open:animate-[cv-fade_200ms_var(--ease-out)]!"
          )}
        >
          <div key={showing ?? "none"} className="flex min-h-0 flex-1 flex-col animate-[cv-fade_200ms_var(--ease-out)]!">
            {held ? (
              <Accepted held={held} heading={heading} onUndo={onUndo} onClose={onClose} />
            ) : (
              order && <Alerting order={order} position={position} serverNow={serverNow} heading={heading} onAccept={onAccept} onDecline={onDecline} onNotNow={onNotNow} />
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Alerting({
  order,
  position,
  serverNow,
  heading,
  onAccept,
  onDecline,
  onNotNow,
}: {
  order: VendorOrder
  position: { index: number; total: number }
  serverNow: number
  heading: React.RefObject<HTMLHeadingElement | null>
  onAccept: (o: VendorOrder) => void
  onDecline: (o: VendorOrder) => void
  onNotNow: () => void
}) {
  const left = Date.parse(order.acceptBy) - serverNow
  return (
    <>
      <div className="flex h-14 flex-none items-center justify-between gap-3 px-2">
        <Button variant="ghost" onClick={onNotNow}>
          Not now
        </Button>
        {position.total > 1 && (
          <span className="pr-3 text-sm text-muted tabular-nums">
            {position.index + 1} of {position.total}
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-2 pb-6">
        <div className="flex flex-col gap-1">
          <p className="truncate text-sm text-muted">
            {order.event.name} · <span className="font-mono">{order.slotLabel}</span>
          </p>
          <DialogPrimitive.Title ref={heading} tabIndex={-1} className="text-display outline-none">
            New order
          </DialogPrimitive.Title>
          <p className="font-mono text-mono text-muted">{order.number}</p>
        </div>
        <p role="timer" className={cn("text-h2 tabular-nums", left < 3 * 60_000 && "text-warning-ink")}>
          {left > 0 ? `Answer in ${formatLeft(left)}` : "Time's up for this order."}
        </p>
        <OrderItems items={order.items} />
        <div className="flex flex-col gap-1 border-t border-border pt-4">
          <p className="text-price tabular-nums">{`Goods ${formatPeso(order.subtotal)}`}</p>
          <p className="text-body text-muted">{recipientLine(order)}</p>
        </div>
      </div>
      <div className="flex flex-none flex-col gap-3 border-t border-border bg-surface px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button block className="h-14 text-body font-semibold" disabled={left <= 0} onClick={() => onAccept(order)}>
          Accept
        </Button>
        <Button block variant="secondary" className="h-12" disabled={left <= 0} onClick={() => onDecline(order)}>
          Decline
        </Button>
      </div>
    </>
  )
}

function Accepted({ held, heading, onUndo, onClose }: { held: Held; heading: React.RefObject<HTMLHeadingElement | null>; onUndo: () => void; onClose: () => void }) {
  // Read after mount, never while rendering.
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const count = now === null ? UNDO_SECONDS : Math.min(UNDO_SECONDS, Math.max(0, Math.ceil((held.until - now) / 1000)))
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-16 pb-6">
        <div className="flex flex-col gap-1">
          <DialogPrimitive.Title ref={heading} tabIndex={-1} className="text-display outline-none">
            {held.error ? "Not accepted" : "Order accepted"}
          </DialogPrimitive.Title>
          <p className="font-mono text-mono text-muted">{held.order.number}</p>
        </div>
        <OrderItems items={held.order.items} />
        {held.error ? (
          <Alert tone="danger">{held.error}</Alert>
        ) : (
          <p className="text-h3">Set the items aside until {clockTime(new Date(held.setAsideUntil).toISOString())}. The customer pays next.</p>
        )}
      </div>
      <div className="flex flex-none flex-col gap-3 border-t border-border bg-surface px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {held.error ? (
          <Button block variant="secondary" className="h-14 text-body" onClick={onClose}>
            Close
          </Button>
        ) : (
          <Button block variant="secondary" className="h-14 text-body" disabled={held.sending} onClick={onUndo}>
            Undo ·{" "}
            <span role="timer" className="tabular-nums">
              {count}
            </span>
          </Button>
        )}
      </div>
    </>
  )
}
