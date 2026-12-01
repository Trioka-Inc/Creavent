"use client"

import { formatTime, manilaParts } from "@creavent/shared"
import * as React from "react"

// Countdowns never trust the phone's clock, which can be minutes off
// (docs/event-shop/02-flows-and-pages.md §3.6): now is the server time of the
// last response plus the time this phone counted since it arrived. The clock
// is read after the page mounts, never while rendering, so a prerender never
// sees a changing value: until the first tick the response's own time stands in.
export function useServerNow(serverTime: string | undefined, receivedAt: number | undefined, tickMs = 1000) {
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const t = setInterval(tick, tickMs)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [tickMs])
  if (now === null) return serverTime ? Date.parse(serverTime) : 0
  return serverNow(serverTime, receivedAt, now)
}

export function serverNow(serverTime: string | undefined, receivedAt: number | undefined, now = Date.now()) {
  return serverTime && receivedAt !== undefined ? Date.parse(serverTime) + (now - receivedAt) : now
}

// "4:48". Rounded up, so the last second reads 0:01, never 0:00 too early.
export function formatLeft(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

// "7:15 PM", in Manila.
export function clockTime(iso: string) {
  return formatTime(manilaParts(iso).time)
}
