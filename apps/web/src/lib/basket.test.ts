import { beforeEach, describe, expect, it } from "vitest"

import { addToBasket, basketQuery, clearBasket, parseBasketQuery, readBasket, setQuantity } from "./basket"

const booth = { eventSlug: "lanang-holiday-flea", vendorSlug: "lolas-ukay", vendorProfileId: "b1000000-0000-4000-8000-000000000001", shopName: "Lola's Ukay" }
const jacket = { productId: "d1000000-0000-4000-8000-000000000001", name: "Denim jacket", price: 450 }
const tote = { productId: "d1000000-0000-4000-8000-000000000002", name: "Vintage tote", price: 800 }

beforeEach(() => localStorage.clear())

// The basket: one booth at a time, kept in this browser until the order is
// placed, and carried to the checkout in its address (02 P5, §1.1).
describe("basket", () => {
  it("adds items from one booth, adding to the quantity of one already in it", () => {
    addToBasket(booth, jacket, 1)
    addToBasket(booth, tote, 2)
    addToBasket(booth, jacket, 2)
    expect(readBasket()).toMatchObject({ ...booth, items: [{ ...jacket, quantity: 3 }, { ...tote, quantity: 2 }] })
  })

  it("caps a line at 20 and drops it at 0", () => {
    addToBasket(booth, jacket, 19)
    addToBasket(booth, jacket, 5)
    expect(readBasket()!.items[0]!.quantity).toBe(20)
    setQuantity(jacket.productId, 0)
    expect(readBasket()).toBeNull()
  })

  it("refuses an item from another booth unless told to start a new basket", () => {
    addToBasket(booth, jacket, 1)
    const other = { ...booth, vendorSlug: "kalye-kicks", vendorProfileId: "b1000000-0000-4000-8000-000000000002" }
    expect(addToBasket(other, tote, 1)).toBe("other_booth")
    expect(readBasket()!.vendorSlug).toBe("lolas-ukay")
    expect(addToBasket(other, tote, 1, { replace: true })).toBe("added")
    expect(readBasket()).toMatchObject({ vendorSlug: "kalye-kicks", items: [{ productId: tote.productId }] })
  })

  it("writes and reads the checkout's ?items=", () => {
    addToBasket(booth, jacket, 1)
    addToBasket(booth, tote, 2)
    const query = basketQuery(readBasket()!)
    expect(query).toBe(`items=${jacket.productId}.1,${tote.productId}.2`)
    expect(parseBasketQuery(`${jacket.productId}.1,${tote.productId}.2`)).toEqual([
      { productId: jacket.productId, quantity: 1 },
      { productId: tote.productId, quantity: 2 },
    ])
  })

  it("ignores a malformed ?items= rather than trusting it", () => {
    expect(parseBasketQuery("nonsense,also.bad,d1000000-0000-4000-8000-000000000001.x")).toEqual([])
    expect(parseBasketQuery(null)).toEqual([])
  })

  it("clears", () => {
    addToBasket(booth, jacket, 1)
    clearBasket()
    expect(readBasket()).toBeNull()
  })
})
