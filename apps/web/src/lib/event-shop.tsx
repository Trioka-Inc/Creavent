"use client"

import * as React from "react"

// The beta hides the event shop behind EVENT_SHOP_ENABLED (docs/beta-hidden-features.md). The root layout
// reads it on the server (event-shop-server.ts) and hands it to the client parts here. On when nothing
// provides it, as in staging and in component tests.
const EventShopContext = React.createContext(true)

export function EventShopProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <EventShopContext value={enabled}>{children}</EventShopContext>
}

export function useEventShop() {
  return React.useContext(EventShopContext)
}
