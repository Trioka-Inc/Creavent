import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { Harness } from "./harness"

export const metadata: Metadata = { title: "Deliveries worst case · Creavent", robots: { index: false } }

// Dev-only break-ui harness for the staff delivery screens (docs/event-shop/04 §3):
// /dev/deliveries?data=worst&view=delivery&state=booked. Not served in production.
export default function DevDeliveriesPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <Suspense>
      <Harness />
    </Suspense>
  )
}
