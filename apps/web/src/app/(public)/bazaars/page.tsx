import { Suspense } from "react"

import { landingMetadata, landingRoute } from "@/components/landing/landing-route"

export const generateMetadata = () => landingMetadata("/bazaars")

const View = () => landingRoute("/bazaars")

// /bazaars (docs/seo-plan.md, PR 2).
export default function BazaarsPage() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
