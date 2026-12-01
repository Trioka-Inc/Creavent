import type { Metadata } from "next"
import { Suspense } from "react"

import { VendorOrderPage } from "@/components/vendor-orders/order-page"

export const metadata: Metadata = { title: "Order · Creavent" }

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <VendorOrderPage id={id} />
}

export default function OrderRoute({ params }: PageProps<"/vendor/orders/[id]">) {
  return (
    <Suspense>
      <View params={params} />
    </Suspense>
  )
}
