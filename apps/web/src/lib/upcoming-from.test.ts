import type { PublicOrganizerPage, PublicVendorPage } from "@creavent/shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { card } from "@/components/listing/fixtures"
import { popupEventFixture, publicEventFixture } from "@/components/public/fixtures"
import { getOrganizerPage, getVendorPage } from "@/lib/public-api"
import { upcomingFrom } from "./upcoming-from"

vi.mock("@/lib/public-api", () => ({ getOrganizerPage: vi.fn(), getVendorPage: vi.fn() }))

const next = [card("Paskong Ukay Night", "2026-12-12")]

beforeEach(() => vi.clearAllMocks())

// docs/seo-plan.md, PR 4: "Next from" on an ended event, from the organizer or
// vendor page the visitor could open, under that page's cache tags.
describe("upcomingFrom", () => {
  it("reads an ended event's organizer page", async () => {
    vi.mocked(getOrganizerPage).mockResolvedValue({ upcoming: next } as PublicOrganizerPage)

    expect(await upcomingFrom(publicEventFixture({ status: "completed" }))).toEqual(next)
    expect(getOrganizerPage).toHaveBeenCalledWith("sari-sari-collective")
  })

  it("reads an ended pop-up's host vendor page", async () => {
    vi.mocked(getVendorPage).mockResolvedValue({ upcoming: next } as PublicVendorPage)

    expect(await upcomingFrom(popupEventFixture({ status: "completed" }))).toEqual(next)
    expect(getVendorPage).toHaveBeenCalledWith("lolas-ukay")
  })

  it("reads nothing while the event is on, or when the page isn't available", async () => {
    vi.mocked(getOrganizerPage).mockResolvedValue(null)
    const ended = publicEventFixture({ status: "completed" })

    expect(await upcomingFrom(publicEventFixture())).toEqual([])
    expect(await upcomingFrom({ ...ended, organizer: { ...ended.organizer!, slug: null } })).toEqual([])
    expect(await upcomingFrom(ended)).toEqual([])
    expect(getOrganizerPage).toHaveBeenCalledTimes(1)
  })
})
