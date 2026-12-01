import type { Metadata } from "next"

import { DeliveriesConsole } from "@/components/admin-deliveries/console"

export const metadata: Metadata = { title: "Deliveries · Admin · Creavent" }

export default function DeliveriesPage() {
  return <DeliveriesConsole />
}
