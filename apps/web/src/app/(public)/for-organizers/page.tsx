import type { Metadata } from "next"

import { ForOrganizersView } from "@/components/role-pages/for-organizers"
import { DEFAULT_OG_IMAGE } from "@/lib/seo"

const title = "Run your market from your phone"
const description = "Take vendor applications, review documents, assign slots and track payments for your flea market, bazaar or pop-up. Then share one link."

export const metadata: Metadata = {
  title: `${title} · Creavent for organizers`,
  description,
  alternates: { canonical: "/for-organizers" },
  openGraph: { title, description, siteName: "Creavent", type: "website", images: [DEFAULT_OG_IMAGE] },
}

// /for-organizers (docs/seo-plan.md, PR 3).
export default function ForOrganizersPage() {
  return <ForOrganizersView />
}
