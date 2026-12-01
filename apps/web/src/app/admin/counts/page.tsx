import type { Metadata } from "next"

import { CountsPage } from "@/components/admin-counts/counts"

export const metadata: Metadata = { title: "Counts · Admin · Creavent" }

export default function AdminCountsPage() {
  return <CountsPage />
}
