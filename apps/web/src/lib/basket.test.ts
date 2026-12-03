import { beforeEach, describe, expect, it } from "vitest"

import { addToBasket, basketLines, basketQuery, clearBasket, parseBasketQuery, readBasket, removeBooth, setQuantity } from "./basket"

const market = { eventSlug: "lanang-holiday-flea", eventName: "Lanang Holiday Flea" }
const lola = { vendorSlug: "lolas-ukay", vendorProfileId: "b1000000-0000-4000-8000-000000000001", shopName: "Lola's Ukay" }
const tita = { vendorSlug: "thrift-tita", vendorProfileId: "b1000000-0000-4000-8000-000000000002", shopName: "Thrift Tita" }
const jacket = { productId: "d1000000-0000-4000-8000-000000000001", name: "Denim jacket", price: 450 }
const tote = { productId: "d1000000-0000-4000-8000-000000000002", name: "Vintage tote", price: 800 }
const bag = { productId: "d1000000-0000-4000-8000-000000000003", name: "Rattan bag", price: 300 }

beforeEach(() => localStorage.clear())

// The basket: one market at a time, any booths at it, kept in this browser until the order is placed, and carried
// to the checkout in its address (02 P5, §1.1; 05 §7.1).
describe("basket", () => {
  it("adds items from one booth, adding to the quantity of one already in it", () => {
    addToBasket(market, lola, jacket, 1)
    addToBasket(market, lola, tote, 2)
    addToBasket(market, lola, jacket, 2)
    expect(readBasket()).toEqual({ ...market, booths: [{ ...lola, items: [{ ...jacket, quantity: 3 }, { ...tote, quantity: 2 }] }] })
  })

  it("adds another booth at the same market to the same basket, with no question", () => {
    addToBasket(market, lola, jacket, 1)
    expect(addToBasket(market, tita, bag, 1)).toBe("added")
    expect(readBasket()!.booths.map((b) => [b.shopName, b.items.map((i) => i.name)])).toEqual([
      ["Lola's Ukay", ["Denim jacket"]],
      ["Thrift Tita", ["Rattan bag"]],
    ])
  })

  it("caps a line at 20, and drops a line at 0 and a booth with no lines left", () => {
    addToBasket(market, lola, jacket, 19)
    addToBasket(market, lola, jacket, 5)
    addToBasket(market, tita, bag, 1)
    expect(readBasket()!.booths[0]!.items[0]!.quantity).toBe(20)
    setQuantity(jacket.productId, 0)
    expect(readBasket()!.booths.map((b) => b.shopName)).toEqual(["Thrift Tita"])
    setQuantity(bag.productId, 0)
    expect(readBasket()).toBeNull()
  })

  it("removes a whole booth", () => {
    addToBasket(market, lola, jacket, 1)
    addToBasket(market, lola, tote, 1)
    addToBasket(market, tita, bag, 1)
    removeBooth(lola.vendorProfileId)
    expect(readBasket()!.booths.map((b) => b.shopName)).toEqual(["Thrift Tita"])
  })

  it("refuses an item from another market unless told to start a new basket", () => {
    addToBasket(market, lola, jacket, 1)
    const other = { eventSlug: "riverside-night-market", eventName: "Riverside Night Market" }
    expect(addToBasket(other, tita, bag, 1)).toBe("other_market")
    expect(readBasket()!.eventSlug).toBe(market.eventSlug)
    expect(addToBasket(other, tita, bag, 1, { replace: true })).toBe("added")
    expect(readBasket()).toEqual({ ...other, booths: [{ ...tita, items: [{ ...bag, quantity: 1 }] }] })
  })

  it("reads a basket saved before baskets held several booths", () => {
    localStorage.setItem("creavent-basket", JSON.stringify({ eventSlug: market.eventSlug, ...lola, items: [{ ...jacket, quantity: 2 }] }))
    expect(readBasket()).toEqual({ eventSlug: market.eventSlug, eventName: null, booths: [{ ...lola, items: [{ ...jacket, quantity: 2 }] }] })
  })

  it("writes and reads the checkout's ?items=, every booth's lines in one list", () => {
    addToBasket(market, lola, jacket, 1)
    addToBasket(market, tita, bag, 2)
    const lines = basketLines(readBasket()!)
    expect(basketQuery(lines)).toBe(`items=${jacket.productId}.1,${bag.productId}.2`)
    expect(parseBasketQuery(`${jacket.productId}.1,${bag.productId}.2`)).toEqual([
      { productId: jacket.productId, quantity: 1 },
      { productId: bag.productId, quantity: 2 },
    ])
  })

  it("ignores a malformed ?items= rather than trusting it", () => {
    expect(parseBasketQuery("nonsense,also.bad,d1000000-0000-4000-8000-000000000001.x")).toEqual([])
    expect(parseBasketQuery(null)).toEqual([])
  })

  it("clears", () => {
    addToBasket(market, lola, jacket, 1)
    clearBasket()
    expect(readBasket()).toBeNull()
  })
})
