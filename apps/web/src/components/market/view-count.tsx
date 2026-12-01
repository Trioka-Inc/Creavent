"use client"

import * as React from "react"

import { api } from "@/lib/api"

// H1's view counter (docs/event-shop/01-data-and-api.md §5.2): one count each time `viewed` opens, "market" for
// the market page or a product's id for its sheet, null while nothing is open. Sent from the browser after it
// renders, so server renders and link prefetches never count. A failed count is dropped.
export function useViewCount(slug: string, viewed: string | null) {
  const sent = React.useRef<string | null>(null)
  React.useEffect(() => {
    // Development runs each effect twice; the ref keeps that to one count.
    if (viewed !== null && viewed !== sent.current) {
      const body = viewed === "market" ? {} : { productId: viewed }
      const count = async () => {
        await api.POST("/api/public/events/{slug}/market/views", { params: { path: { slug } }, body })
      }
      count().catch(() => {})
    }
    sent.current = viewed
  }, [slug, viewed])
}

// For the server-rendered market page.
export function MarketVisitCount({ slug }: { slug: string }) {
  useViewCount(slug, "market")
  return null
}
