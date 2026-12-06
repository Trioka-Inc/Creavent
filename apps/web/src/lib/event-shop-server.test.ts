import { afterEach, describe, expect, it, vi } from "vitest"

import { eventShopEnabled } from "./event-shop-server"

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  }),
}))

afterEach(() => vi.unstubAllEnvs())

// The beta's switch (docs/beta-plan.md, step 3), read on the server: off unless exactly "true".
describe("eventShopEnabled", () => {
  it.each([
    [undefined, false],
    ["", false],
    ["false", false],
    ["TRUE", false],
    ["true", true],
  ])("reads EVENT_SHOP_ENABLED=%j as %j", (value, enabled) => {
    vi.stubEnv("EVENT_SHOP_ENABLED", value)
    expect(eventShopEnabled()).toBe(enabled)
  })
})

// Items 5, 7 to 10 and 14 to 16 of docs/beta-hidden-features.md: page not found while the shop is off.
describe("the shop's pages", () => {
  const layouts = {
    "/events/[slug]/shop": () => import("@/app/(public)/events/[slug]/shop/layout"),
    "/orders": () => import("@/app/(account)/orders/layout"),
    "/account/addresses": () => import("@/app/(account)/account/addresses/layout"),
    "/vendor/orders": () => import("@/app/vendor/orders/layout"),
    "/vendor/products": () => import("@/app/vendor/products/layout"),
    "/admin/deliveries": () => import("@/app/admin/deliveries/layout"),
    "/admin/refunds": () => import("@/app/admin/refunds/layout"),
    "/admin/counts": () => import("@/app/admin/counts/layout"),
  }

  it.each(Object.entries(layouts))("%s is not found when the shop is off", async (_path, load) => {
    const { default: Layout } = await load()
    vi.stubEnv("EVENT_SHOP_ENABLED", "false")
    expect(() => Layout({ children: "Page" })).toThrow("NEXT_HTTP_ERROR_FALLBACK;404")
  })

  it.each(Object.entries(layouts))("%s shows its page when the shop is on", async (_path, load) => {
    const { default: Layout } = await load()
    expect(Layout({ children: "Page" })).toBe("Page")
  })

  // Otherwise the page's own title ("Your orders · Creavent") shows in the tab of the not found page.
  it.each(Object.entries(layouts))("%s gives no title of its own when the shop is off", async (_path, load) => {
    const { generateMetadata } = await load()
    vi.stubEnv("EVENT_SHOP_ENABLED", "false")
    expect(() => generateMetadata()).toThrow("NEXT_HTTP_ERROR_FALLBACK;404")
  })

  it.each(Object.entries(layouts))("%s leaves the title to its page when the shop is on", async (_path, load) => {
    const { generateMetadata } = await load()
    expect(generateMetadata()).toEqual({})
  })
})
