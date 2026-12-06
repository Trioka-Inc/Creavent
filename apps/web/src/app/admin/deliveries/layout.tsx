import type * as React from "react"

import { requireEventShop } from "@/lib/event-shop-server"

// Part of the event shop, which the beta hides (docs/beta-hidden-features.md).
export default function EventShopLayout({ children }: { children: React.ReactNode }) {
  requireEventShop()
  return children
}
