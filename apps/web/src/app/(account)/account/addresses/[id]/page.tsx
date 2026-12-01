import type { Metadata } from "next"
import { Suspense } from "react"

import { EditAddressPage } from "@/components/addresses/address-pages"

export const metadata: Metadata = { title: "Edit address · Creavent" }

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <EditAddressPage id={id} />
}

export default function AddressRoute({ params }: PageProps<"/account/addresses/[id]">) {
  return (
    <Suspense>
      <View params={params} />
    </Suspense>
  )
}
