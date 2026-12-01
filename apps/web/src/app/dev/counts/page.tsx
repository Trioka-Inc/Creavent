import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { Harness } from "./harness"

export const metadata: Metadata = { title: "Counts worst case · Creavent", robots: { index: false } }

// Dev-only break-ui harness for the admin counts page (docs/event-shop/04 §3): /dev/counts?data=worst. Not
// served in production.
export default function DevCountsPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <Suspense>
      <Harness />
    </Suspense>
  )
}
