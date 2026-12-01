import type { Metadata } from "next"

import { OrdersInbox } from "@/components/vendor-orders/inbox"

export const metadata: Metadata = { title: "Orders · Creavent" }

export default function Page() {
  return <OrdersInbox />
}
