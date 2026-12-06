import { Suspense } from "react"

import { landingMetadata, landingRoute } from "@/components/landing/landing-route"

export const generateMetadata = () => landingMetadata("/pop-ups")

const View = () => landingRoute("/pop-ups")

// /pop-ups (docs/seo-plan.md, PR 2).
export default function PopUpsPage() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
