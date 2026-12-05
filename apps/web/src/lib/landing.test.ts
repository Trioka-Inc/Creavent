import { describe, expect, it } from "vitest"

import { landingPathForType, listingCanonical } from "./landing"

// Landing pages (docs/seo-plan.md, PR 2).
describe("listingCanonical", () => {
  it("points a filtered listing that matches a landing page exactly to that page", () => {
    expect(listingCanonical({ type: "flea-market" })).toBe("/flea-markets")
    expect(listingCanonical({ type: "bazaar" })).toBe("/bazaars")
    expect(listingCanonical({ type: "pop-up" })).toBe("/pop-ups")
    expect(listingCanonical({ when: "weekend" })).toBe("/this-weekend")
  })

  it("points every other listing address to the plain listing", () => {
    expect(listingCanonical({})).toBe("/")
    expect(listingCanonical({ type: "flea-market", when: "weekend" })).toBe("/")
    expect(listingCanonical({ type: "bazaar", city: "Davao City" })).toBe("/")
    expect(listingCanonical({ when: "weekend", q: "vintage" })).toBe("/")
    expect(listingCanonical({ type: "pop-up", view: "calendar" })).toBe("/")
    expect(listingCanonical({ type: "night-market" })).toBe("/")
    expect(listingCanonical({ when: "2weeks" })).toBe("/")
  })
})

describe("landingPathForType", () => {
  it("is the landing page of a type that has one", () => {
    expect(landingPathForType("flea-market")).toBe("/flea-markets")
    expect(landingPathForType("bazaar")).toBe("/bazaars")
    expect(landingPathForType("pop-up")).toBe("/pop-ups")
    expect(landingPathForType("night-market")).toBeUndefined()
  })
})
