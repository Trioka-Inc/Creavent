import type { Metadata } from "next"
import { Suspense } from "react"

import { DeliveryPage } from "@/components/admin-deliveries/delivery-page"

export const metadata: Metadata = { title: "Delivery · Admin · Creavent" }

async function Delivery({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <DeliveryPage id={id} />
}

export default function AdminDeliveryPage({ params }: PageProps<"/admin/deliveries/[id]">) {
  return (
    <Suspense>
      <Delivery params={params} />
    </Suspense>
  )
}
