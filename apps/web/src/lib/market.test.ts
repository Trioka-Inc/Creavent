import { describe, expect, it } from "vitest"

import { marketProduct, marketVendor } from "@/components/market/fixtures"

import { filterMarket, shopSummary } from "./market"

const lola = marketVendor("Lola's Ukay", "A-03", [
  marketProduct("Denim jacket", "Preloved clothing"),
  marketProduct("Vintage tote", "Bags"),
])
const empty = marketVendor("Paper Bayani", "A-01", [])
const kape = marketVendor("Kape Dabaw", "B-02", [marketProduct("Cold brew", "Food and drinks", { orderableCategory: false })])
const habi = marketVendor("Habi Mindanao", "C-01", [marketProduct("T'nalak table runner", "Handmade and crafts"), marketProduct("Abaca tote", "Bags")])
const vendors = [empty, lola, kape, habi]

const names = (r: ReturnType<typeof filterMarket>) => r.vendors.map((v) => [v.vendor.shopName, v.products.map((p) => p.name)])

describe("filterMarket", () => {
  it("lists vendors with products first, keeping slot order, and the categories with their product counts", () => {
    const r = filterMarket(vendors, {})

    expect(names(r)).toEqual([
      ["Lola's Ukay", ["Denim jacket", "Vintage tote"]],
      ["Kape Dabaw", ["Cold brew"]],
      ["Habi Mindanao", ["T'nalak table runner", "Abaca tote"]],
      ["Paper Bayani", []],
    ])
    expect(r.categories).toEqual([
      { name: "Bags", count: 2 },
      { name: "Food and drinks", count: 1 },
      { name: "Handmade and crafts", count: 1 },
      { name: "Preloved clothing", count: 1 },
    ])
    expect(r.total).toBe(5)
    expect(r.category).toBeNull()
  })

  it("keeps only the vendors with a product in the picked category, with only those products", () => {
    const r = filterMarket(vendors, { category: "Bags" })

    expect(names(r)).toEqual([
      ["Lola's Ukay", ["Vintage tote"]],
      ["Habi Mindanao", ["Abaca tote"]],
    ])
    expect(r.category).toBe("Bags")
  })

  it("searches product and shop names, ignoring case, accents and apostrophes, with every word matching", () => {
    expect(names(filterMarket(vendors, { q: "TOTE" }))).toEqual([
      ["Lola's Ukay", ["Vintage tote"]],
      ["Habi Mindanao", ["Abaca tote"]],
    ])
    expect(names(filterMarket(vendors, { q: "lolas" }))).toEqual([["Lola's Ukay", ["Denim jacket", "Vintage tote"]]])
    expect(names(filterMarket(vendors, { q: "tnalák" }))).toEqual([["Habi Mindanao", ["T'nalak table runner"]]])
    expect(names(filterMarket(vendors, { q: "lola tote" }))).toEqual([["Lola's Ukay", ["Vintage tote"]]])
  })

  it("counts each category within the search, and finds nothing for a search that matches nothing", () => {
    const r = filterMarket(vendors, { q: "tote" })
    expect(r.categories).toEqual([
      { name: "Bags", count: 2 },
      { name: "Food and drinks", count: 0 },
      { name: "Handmade and crafts", count: 0 },
      { name: "Preloved clothing", count: 0 },
    ])
    expect(r.total).toBe(2)

    expect(filterMarket(vendors, { q: "bike" }).vendors).toEqual([])
  })

  it("ignores a category the market doesn't have, and blank searches", () => {
    const r = filterMarket(vendors, { category: "Spaceships", q: "  " })

    expect(r.category).toBeNull()
    expect(r.vendors).toHaveLength(4)
  })
})

// A shop card gets only what it shows (B3c), not the shop's product list.
describe("shopSummary", () => {
  it("keeps the shop's name, booth, categories and item count, with its booth photo as the cover", () => {
    const shop = { ...lola, avatarUrl: "https://files.test/lola.webp" }

    expect(shopSummary(shop)).toEqual({
      vendorProfileId: lola.vendorProfileId,
      slug: lola.slug,
      shopName: "Lola's Ukay",
      slotLabel: "A-03",
      categories: ["Preloved clothing", "Bags"],
      cover: "https://files.test/lola.webp",
      itemCount: 2,
      foodOnly: false,
    })
  })

  it("uses the first product photo without a booth photo, and none without either", () => {
    const shop = marketVendor("Kalye Kicks", "B-04", [marketProduct("Sneakers"), marketProduct("Runners", "Preloved clothing", { photoUrls: ["https://files.test/runners.webp"] })])

    expect(shopSummary(shop).cover).toBe("https://files.test/runners.webp")
    expect(shopSummary(empty).cover).toBeNull()
  })

  it("marks a shop that sells only food, and not one with no products", () => {
    expect(shopSummary(kape).foodOnly).toBe(true)
    expect(shopSummary(empty)).toMatchObject({ itemCount: 0, foodOnly: false })
  })
})
