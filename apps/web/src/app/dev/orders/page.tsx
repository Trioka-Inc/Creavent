import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { Harness } from "./harness"

export const metadata: Metadata = { title: "Orders worst case · Creavent", robots: { index: false } }

// Dev-only break-ui harness for the ordering screens (docs/event-shop/04 §3):
// /dev/orders?data=worst&view=alert. Not served in production.
export default function DevOrdersPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <Suspense>
      <Harness />
    </Suspense>
  )
}
