import type { Metadata } from "next"

import { OrdersList } from "@/components/consumer-orders/orders-list"

export const metadata: Metadata = { title: "Your orders · Creavent" }

export default function Page() {
  return <OrdersList />
}
