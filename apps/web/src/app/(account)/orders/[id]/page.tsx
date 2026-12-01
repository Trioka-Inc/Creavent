import type { Metadata } from "next"
import { Suspense } from "react"

import { OrderPage } from "@/components/consumer-orders/order-page"

export const metadata: Metadata = { title: "Order · Creavent" }

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <OrderPage id={id} />
}

export default function OrderRoute({ params }: PageProps<"/orders/[id]">) {
  return (
    <Suspense>
      <View params={params} />
    </Suspense>
  )
}
