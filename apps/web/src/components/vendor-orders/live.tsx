"use client"

import type { VendorOrder, VendorOrders } from "@creavent/shared"
import { WarningIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { api } from "@/lib/api"
import { serverNow, useServerNow } from "@/lib/server-clock"
import { NewOrderAlert, UNDO_SECONDS } from "./new-order-alert"
import { DeclineSheet } from "./reason-sheet"
import { playChime, resumeSound, soundOn } from "./sound"

// Polling is the prototype's live update (docs/event-shop/00-overview.md §4,
// 03 §8.1). shortcut: alerts only while a vendor page is open and the screen
// is on; a locked phone gets the email only. Upgrade to Web Push when vendors
// miss orders in the pilot (H3's expiry share).
const POLL_MS = 5000
const REPEAT_CHIME_MS = 30_000
// A held accept is sent at once when accept_by is this close (01 §5.5).
const ACCEPT_BY_MARGIN_MS = 15_000
const VIBRATE = [300, 150, 300, 150, 300]

export type Inbox = VendorOrders & { receivedAt: number }
type Held = { order: VendorOrder; until: number; setAsideUntil: number; fromAlert: boolean; error?: string; sending?: boolean }

type Live = {
  inbox: Inbox | undefined
  isError: boolean
  offline: boolean
  updatedAt: number
  refresh: () => Promise<unknown>
  accept: (order: VendorOrder, fromAlert?: boolean) => void
  decline: (order: VendorOrder) => void
  // The order a held accept is waiting on, so its card shows the confirmation instead of buttons.
  heldId: string | null
  // The Orders page, while it is open, so the inbox always polls (02 P6).
  watchInbox: (open: boolean) => void
  wakeLock: { wanted: boolean; held: boolean; supported: boolean; set: (on: boolean) => void }
}

const LiveOrders = React.createContext<Live | null>(null)
export const useLiveOrders = () => React.useContext(LiveOrders)
export const vendorOrdersKey = ["vendor", "orders", "open"] as const

// The vendor area's order watcher: every /vendor page polls while the vendor
// has a market taking orders or an open order, and the Orders page always
// does, so a new order opens the full-screen alert on any vendor page (02 P6).
export function VendorOrdersProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  // The Orders page says it is open, so it always polls (no path read here: the shell renders outside Suspense).
  const [onInbox, setOnInbox] = React.useState(false)
  const queryClient = useQueryClient()
  const [failures, setFailures] = React.useState(0)
  const query = useQuery({
    queryKey: vendorOrdersKey,
    enabled,
    staleTime: 0,
    // Keep polling while the phone says it is offline, so the failures count and the warning shows (the default pauses).
    networkMode: "always",
    refetchIntervalInBackground: false,
    refetchInterval: (q) => (onInbox || q.state.data?.orderingNow.length || q.state.data?.openCount ? POLL_MS : false),
    queryFn: async (): Promise<Inbox> => {
      try {
        const { data, response } = await api.GET("/api/vendor/orders", { params: { query: { view: "open" } } })
        if (!data) throw new Error(`GET /api/vendor/orders failed with ${response.status}`)
        setFailures(0)
        return { ...data, receivedAt: Date.now() }
      } catch (error) {
        setFailures((n) => n + 1)
        throw error
      }
    },
  })
  const inbox = query.data
  const now = useServerNow(inbox?.serverTime, inbox?.receivedAt)

  // New = an id not in an earlier answer. The first answer is the baseline,
  // with no alert and no sound (03 §8.1).
  const seen = React.useRef<Set<string> | null>(null)
  const statuses = React.useRef(new Map<string, VendorOrder["status"]>())
  const [alertIds, setAlertIds] = React.useState<string[]>([])
  React.useEffect(() => {
    if (!inbox) return
    const placed = inbox.orders.filter((o) => o.status === "placed")
    // The paid tone plays once when an order this page saw waiting for payment is paid (02 P6).
    const paid = inbox.orders.some((o) => o.status === "paid" && statuses.current.get(o.id) === "accepted")
    for (const o of inbox.orders) statuses.current.set(o.id, o.status)
    if (paid && soundOn()) playChime("paid")
    if (!seen.current) {
      seen.current = new Set(inbox.orders.map((o) => o.id))
      return
    }
    const fresh = placed.filter((o) => !seen.current!.has(o.id))
    for (const o of inbox.orders) seen.current.add(o.id)
    const waiting = new Set(placed.map((o) => o.id))
    // An answered or canceled order leaves the alert; new ones join at the end.
    setAlertIds((ids) => {
      const next = [...ids.filter((id) => waiting.has(id)), ...fresh.map((o) => o.id)]
      return next.length === ids.length && next.every((id, i) => id === ids[i]) ? ids : next
    })
    if (fresh.length && soundOn()) {
      playChime("new")
      navigator.vibrate?.(VIBRATE)
    }
  }, [inbox])

  // The chime repeats every 30 seconds while any order waits (proposed, 02 P6).
  const waiting = (inbox?.openCount ?? 0) > 0
  React.useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && soundOn()) playChime("new")
    }, REPEAT_CHIME_MS)
    return () => clearInterval(t)
  }, [waiting])

  // "(1) New order · Creavent" while orders wait (02 P6).
  const original = React.useRef<string | null>(null)
  const placedCount = inbox?.openCount ?? 0
  React.useEffect(() => {
    const ours = /^\(\d+\) New order · Creavent$/
    if (placedCount > 0) {
      if (!ours.test(document.title)) original.current = document.title
      document.title = `(${placedCount}) New order · Creavent`
    } else if (ours.test(document.title) && original.current) {
      document.title = original.current
    }
  }, [placedCount, inbox])

  // Sound can be suspended after a call or a lock: ask again when the page is back or tapped (03 §8.1).
  React.useEffect(() => {
    const visible = () => document.visibilityState === "visible" && resumeSound()
    document.addEventListener("visibilitychange", visible)
    window.addEventListener("pointerdown", resumeSound)
    return () => {
      document.removeEventListener("visibilitychange", visible)
      window.removeEventListener("pointerdown", resumeSound)
    }
  }, [])

  // ─── Accept, held in the browser for the 10-second Undo (01 §5.5) ─────────
  const [held, setHeld] = React.useState<Held | null>(null)
  const heldRef = React.useRef(held)
  const inboxRef = React.useRef(inbox)
  React.useEffect(() => {
    heldRef.current = held
    inboxRef.current = inbox
  })

  const send = React.useCallback(
    async (keepalive = false) => {
      const h = heldRef.current
      if (!h || h.sending || h.error) return
      heldRef.current = { ...h, sending: true }
      setHeld(heldRef.current)
      // A lost connection is shown, never left on "sending": the card shows the truth after the refresh.
      const res = await api
        .POST("/api/vendor/orders/{id}/accept", { params: { path: { id: h.order.id } }, ...(keepalive ? { keepalive: true } : {}) })
        .catch(() => ({ data: undefined, error: { message: "We couldn't send your accept. Check your connection, then accept it again." } }))
      heldRef.current = res.data ? null : { ...h, sending: false, error: saveError(res.error).message }
      setHeld(heldRef.current)
      void queryClient.invalidateQueries({ queryKey: ["vendor", "orders"] })
    },
    [queryClient]
  )

  const heldActive = Boolean(held && !held.sending && !held.error)
  React.useEffect(() => {
    if (!heldActive) return
    const due = () => {
      const h = heldRef.current
      if (!h) return
      const left = Date.parse(h.order.acceptBy) - serverNow(inboxRef.current?.serverTime, inboxRef.current?.receivedAt)
      if (Date.now() >= h.until || left < ACCEPT_BY_MARGIN_MS) void send()
    }
    const t = setInterval(due, 250)
    due()
    // Never lose a held accept to a locked phone or a closed tab.
    const now = () => void send(true)
    const hidden = () => document.visibilityState === "hidden" && now()
    window.addEventListener("pagehide", now)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      clearInterval(t)
      window.removeEventListener("pagehide", now)
      document.removeEventListener("visibilitychange", hidden)
      // Leaving the vendor area (Back) unmounts this: send now. A no-op after Undo, a send or an error.
      now()
    }
  }, [heldActive, send])

  const accept = React.useCallback((order: VendorOrder, fromAlert = false) => {
    setAlertIds((ids) => ids.filter((id) => id !== order.id))
    const i = inboxRef.current
    const sendAt = serverNow(i?.serverTime, i?.receivedAt) + UNDO_SECONDS * 1000
    heldRef.current = { order, until: Date.now() + UNDO_SECONDS * 1000, setAsideUntil: sendAt + (i?.payMinutes ?? 10) * 60_000, fromAlert }
    setHeld(heldRef.current)
  }, [])

  function undo() {
    const h = heldRef.current
    heldRef.current = null
    setHeld(null)
    if (h?.fromAlert) setAlertIds((ids) => [h.order.id, ...ids])
  }

  // ─── Decline ──────────────────────────────────────────────────────────────
  const [declining, setDeclining] = React.useState<VendorOrder | null>(null)
  async function submitDecline(input: { reason: VendorOrder["declineReason"] & string; note: string }) {
    const order = declining!
    const res = await api.POST("/api/vendor/orders/{id}/decline", { params: { path: { id: order.id } }, body: { reason: input.reason, note: input.note } })
    if (!res.data) return saveError(res.error).message
    setDeclining(null)
    setAlertIds((ids) => ids.filter((id) => id !== order.id))
    toast.success(`${order.number} declined. The customer is emailed.`)
    void queryClient.invalidateQueries({ queryKey: ["vendor", "orders"] })
    return null
  }

  // ─── Keep screen on (03 §8.1) ─────────────────────────────────────────────
  const [wakeWanted, setWakeWanted] = React.useState(false)
  const [wakeHeld, setWakeHeld] = React.useState(false)
  const wakeSupported = typeof navigator !== "undefined" && "wakeLock" in navigator
  React.useEffect(() => {
    if (!wakeWanted || !wakeSupported) return
    let lock: WakeLockSentinel | null = null
    const request = () =>
      navigator.wakeLock
        .request("screen")
        .then((l) => {
          lock = l
          setWakeHeld(true)
          l.addEventListener("release", () => setWakeHeld(false))
        })
        .catch(() => setWakeHeld(false))
    void request()
    // The browser drops the lock whenever the page is hidden, so ask again on return.
    const visible = () => document.visibilityState === "visible" && void request()
    document.addEventListener("visibilitychange", visible)
    return () => {
      document.removeEventListener("visibilitychange", visible)
      void lock?.release()
      setWakeHeld(false)
    }
  }, [wakeWanted, wakeSupported])

  const alertOrders = alertIds.flatMap((id) => inbox?.orders.find((o) => o.id === id) ?? [])
  const live: Live = {
    inbox,
    isError: query.isError,
    offline: failures >= 2,
    updatedAt: query.dataUpdatedAt,
    refresh: query.refetch,
    accept,
    decline: setDeclining,
    heldId: held?.order.id ?? null,
    watchInbox: setOnInbox,
    wakeLock: { wanted: wakeWanted, held: wakeHeld, supported: wakeSupported, set: setWakeWanted },
  }

  return (
    <LiveOrders.Provider value={live}>
      {failures >= 2 && (
        <div role="alert" className="sticky top-0 z-40 flex items-start gap-3 bg-warning-soft px-4 py-3 text-sm text-warning-ink">
          <WarningIcon aria-hidden="true" className="mt-0.5 size-5 flex-none" />
          Can&apos;t reach Creavent. Check your connection. Orders may be waiting.
        </div>
      )}
      {children}
      <NewOrderAlert
        order={alertOrders[0] ?? null}
        position={{ index: 0, total: alertOrders.length }}
        held={held}
        serverNow={now}
        onAccept={(o) => accept(o, true)}
        onDecline={setDeclining}
        onNotNow={() => setAlertIds([])}
        onUndo={undo}
        onClose={() => setHeld(null)}
      />
      {declining && <DeclineSheet number={declining.number} open onOpenChange={(open) => !open && setDeclining(null)} onSubmit={submitDecline} />}
    </LiveOrders.Provider>
  )
}
