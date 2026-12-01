import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { WorstCase } from "./worst-case"

export const metadata: Metadata = { title: "Products worst case · Creavent", robots: { index: false } }

// Dev-only break-ui harness for the products screens (docs/event-shop/04 §3).
// Not served in production.
export default function DevProductsPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <Suspense>
      <WorstCase />
    </Suspense>
  )
}
