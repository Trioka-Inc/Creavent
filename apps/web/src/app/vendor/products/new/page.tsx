import type { Metadata } from "next"

import { NewProduct } from "@/components/products/product-form"

export const metadata: Metadata = { title: "Add a product · Creavent" }

export default function Page() {
  return <NewProduct />
}
