import type { OrderingStatus } from "@creavent/shared"
import { describe, expect, it } from "vitest"

import { orderingBanner } from "./ordering"

// Lanang Holiday Flea, Fri Dec 18 to Sun Dec 20, 3 PM to 11 PM daily, last orders at 10 PM.
const status: OrderingStatus = {
  serverTime: "2026-12-19T11:00:00.000Z",
  enabled: true,
  startsAt: "2026-12-18T07:00:00.000Z",
  endsAt: "2026-12-20T15:00:00.000Z",
  cutoffMinutes: 60,
  acceptMinutes: 5,
  deliveryFeeFrom: 50,
  deliveryCities: ["Davao City"],
  eventName: "Lanang Holiday Flea",
  venueName: "Sampaguita Event Grounds",
  booths: [],
}
const at = (iso: string, s: Partial<OrderingStatus> = {}) => orderingBanner({ ...status, ...s }, Date.parse(iso))

// The ordering banner (docs/event-shop/02-flows-and-pages.md P3).
describe("orderingBanner", () => {
  it("before the first day", () => {
    expect(at("2026-12-17T20:00:00+08:00")).toEqual({ open: false, tone: "info", text: "Ordering opens Fri, Dec 18 · 3 PM. Browse now and order once the market opens." })
  })

  it("on a market day before opening", () => {
    expect(at("2026-12-19T10:00:00+08:00")).toEqual({ open: false, tone: "info", text: "Ordering opens today, 3 PM." })
  })

  it("open, with the starting fee and the area", () => {
    expect(at("2026-12-19T19:00:00+08:00")).toEqual({ open: true, tone: "success", text: "Ordering is open until 10 PM. Delivery from ₱50 within Davao City." })
  })

  it("open with a courier that quotes each trip", () => {
    expect(at("2026-12-19T19:00:00+08:00", { deliveryFeeFrom: null }).text).toBe("Ordering is open until 10 PM. Delivery within Davao City. The fee depends on your address.")
  })

  it("closed for today, opening tomorrow", () => {
    expect(at("2026-12-19T22:00:00+08:00")).toEqual({ open: false, tone: "info", text: "Ordering closed for today. It opens again tomorrow, 3 PM." })
  })

  it("ended after the last day's cutoff", () => {
    expect(at("2026-12-20T22:30:00+08:00").text).toBe("Ordering has ended for this market.")
  })

  it("off when the organizer turned it off, the venue has no pin, or the fee config is missing", () => {
    expect(at("2026-12-19T19:00:00+08:00", { enabled: false })).toEqual({ open: false, tone: "info", text: "Online ordering is off for this market. Buy at the booths." })
  })
})
