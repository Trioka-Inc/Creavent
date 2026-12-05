import { Suspense } from "react"

import { landingMetadata, landingRoute } from "@/components/landing/landing-route"

export const generateMetadata = () => landingMetadata("/flea-markets")

const View = () => landingRoute("/flea-markets")

// /flea-markets (docs/seo-plan.md, PR 2).
export default function FleaMarketsPage() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
