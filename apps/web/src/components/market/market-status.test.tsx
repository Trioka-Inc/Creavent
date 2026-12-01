import { manilaInstant, manilaParts, type OrderingStatus } from "@creavent/shared"
import { screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"

import { MarketStatus, orderingPill } from "./market-status"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))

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
const at = (iso: string, s: Partial<OrderingStatus> = {}) => orderingPill({ ...status, ...s }, Date.parse(iso))

// The compact live status on the home page and the market page (B3c): the
// ordering banner's rows (docs/event-shop/02 P3) in a few words.
describe("orderingPill", () => {
  it("is open now, with the last order time and the starting fee", () => {
    expect(at("2026-12-19T19:00:00+08:00")).toEqual({ open: true, badge: "Open now", text: "Orders until 10 PM", fee: "Delivery from ₱50" })
  })

  it("names no starting fee when the courier quotes each trip", () => {
    expect(at("2026-12-19T19:00:00+08:00", { deliveryFeeFrom: null }).fee).toBe("Delivery fee by address")
  })

  it("says when orders open: before the first day, later today, or tomorrow", () => {
    expect(at("2026-12-17T20:00:00+08:00")).toEqual({ open: false, badge: "Closed now", text: "Orders open Fri, Dec 18, 3 PM", fee: "Delivery from ₱50" })
    expect(at("2026-12-19T10:00:00+08:00").text).toBe("Orders open today, 3 PM")
    expect(at("2026-12-19T22:30:00+08:00").text).toBe("Orders open tomorrow, 3 PM")
  })

  it("has ended after the last day's cutoff", () => {
    expect(at("2026-12-20T22:30:00+08:00")).toEqual({ open: false, badge: "Ordering has ended", text: null, fee: null })
  })

  it("sends shoppers to the booths when online ordering is off", () => {
    expect(at("2026-12-19T19:00:00+08:00", { enabled: false })).toEqual({ open: false, badge: "Buy at the booths", text: null, fee: null })
  })
})

describe("MarketStatus", () => {
  it("reads the market's ordering status live", async () => {
    // Open all day from yesterday to tomorrow, so this doesn't depend on the hour.
    const day = (offset: number) => manilaParts(new Date(Date.now() + offset * 86_400_000)).date
    const open = { ...status, startsAt: manilaInstant(day(-1), "00:00").toISOString(), endsAt: manilaInstant(day(1), "23:59").toISOString(), cutoffMinutes: 0, serverTime: new Date().toISOString() }
    vi.mocked(api.GET).mockResolvedValue({ data: open, response: { status: 200 } } as never)
    renderWithQuery(<MarketStatus slug="lanang-holiday-flea" />)

    expect(await screen.findByText("Open now")).toBeInTheDocument()
    expect(screen.getByText(/^Orders until /)).toBeInTheDocument()
    expect(screen.getByText("Delivery from ₱50")).toBeInTheDocument()
    expect(api.GET).toHaveBeenCalledWith("/api/events/{slug}/ordering", { params: { path: { slug: "lanang-holiday-flea" } } })
  })
})
