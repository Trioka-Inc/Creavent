import { notFound } from "next/navigation"

// The beta's switch for the event shop (docs/beta-hidden-features.md): a server-side setting on Vercel, not
// NEXT_PUBLIC_, off unless exactly "true". Changing it takes a redeploy, not a code change.
export function eventShopEnabled() {
  return process.env.EVENT_SHOP_ENABLED === "true"
}

// For the shop's pages: page not found while the shop is off.
export function requireEventShop() {
  if (!eventShopEnabled()) notFound()
}
