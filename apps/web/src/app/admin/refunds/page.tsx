import type { Metadata } from "next"

import { RefundsPage } from "@/components/admin-refunds/refunds"

export const metadata: Metadata = { title: "Refunds · Admin · Creavent" }

export default function AdminRefundsPage() {
  return <RefundsPage />
}
