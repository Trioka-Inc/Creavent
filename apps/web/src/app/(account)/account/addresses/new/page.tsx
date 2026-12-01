import type { Metadata } from "next"

import { NewAddressPage } from "@/components/addresses/address-pages"

export const metadata: Metadata = { title: "Add an address · Creavent" }

export default function Page() {
  return <NewAddressPage />
}
