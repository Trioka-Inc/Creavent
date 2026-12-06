import type * as React from "react"

import { requireEventShop } from "@/lib/event-shop-server"

// Part of the event shop, which the beta hides (docs/beta-hidden-features.md).
// Not found before the page's own title resolves, so the tab doesn't name a hidden page.
export function generateMetadata() {
  requireEventShop()
  return {}
}

export default function EventShopLayout({ children }: { children: React.ReactNode }) {
  requireEventShop()
  return children
}
