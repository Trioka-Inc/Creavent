import type { Metadata } from "next"
import { connection } from "next/server"
import { Suspense } from "react"

import { ForVendorsView } from "@/components/role-pages/for-vendors"
import { getListing } from "@/lib/public-api"
import { DEFAULT_OG_IMAGE } from "@/lib/seo"

const title = "Find markets to sell at"
const description = "See flea markets, bazaars and pop-ups looking for vendors, apply with one shop profile, and pay for your slot. Free for founding users."

export const metadata: Metadata = {
  title: `${title} · Creavent for vendors`,
  description,
  alternates: { canonical: "/for-vendors" },
  openGraph: { title, description, siteName: "Creavent", type: "website", images: [DEFAULT_OG_IMAGE] },
}

async function View() {
  // Read when asked, not while building: the build has no API to call. The
  // count is the one the home page shows beside "Sell at these events".
  await connection()
  const listing = await getListing("")
  return <ForVendorsView count={listing.openToVendors} />
}

// /for-vendors (docs/seo-plan.md, PR 3). The cached public page for everyone;
// a signed-in vendor's view replaces the open calls block in the browser.
export default function ForVendorsPage() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
