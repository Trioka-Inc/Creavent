import { Suspense } from "react"

import { landingMetadata, landingRoute } from "@/components/landing/landing-route"

export const generateMetadata = () => landingMetadata("/this-weekend")

const View = () => landingRoute("/this-weekend")

// /this-weekend (docs/seo-plan.md, PR 2).
export default function ThisWeekendPage() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
