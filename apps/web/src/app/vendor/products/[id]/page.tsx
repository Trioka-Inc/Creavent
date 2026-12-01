import type { Metadata } from "next"
import { Suspense } from "react"

import { EditProduct } from "@/components/products/product-form"

export const metadata: Metadata = { title: "Product · Creavent" }

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <EditProduct id={id} />
}

export default function ProductRoute({ params }: PageProps<"/vendor/products/[id]">) {
  return (
    <Suspense>
      <View params={params} />
    </Suspense>
  )
}
