import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { CountsPage } from "./counts"
import { demoCounts, emptyCounts, KALACHUCHI } from "./fixtures"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))

beforeEach(() => {
  vi.clearAllMocks()
})

const serve = (data: unknown) => vi.mocked(api.GET).mockResolvedValue({ data, response: { status: 200 } } as never)
const section = (name: RegExp) => screen.getByRole("region", { name })
const row = (table: HTMLElement, name: string) => within(table).getByRole("row", { name: new RegExp(`^${name}`) })

// /admin/counts (docs/event-shop/00-overview.md §1, 04 §2 B7): H1 to H5 and the fee against the fare.
describe("CountsPage (/admin/counts)", () => {
  it("shows H1 and H2 per event: market visits and product views, orders per shop and the average paid order", async () => {
    serve(demoCounts)
    renderWithQuery(<CountsPage />)

    const h1 = await screen.findByRole("region", { name: "H1 Consumers browse a market online before and during it" })
    expect(row(h1, "Kalachuchi Weekday Market")).toHaveTextContent("Kalachuchi Weekday Market1,2503,410")
    const h2 = section(/^H2 Consumers order from booths/)
    expect(row(h2, "Lola's Ukay")).toHaveTextContent("Lola's UkayKalachuchi Weekday Market73₱1,116.67")
    expect(row(h2, "Kalye Kicks")).toHaveTextContent("Kalye KicksRiverside Night Market10None")
  })

  it("shows H3 to H5 as shares with what they count, and says plainly what isn't booked without staff", async () => {
    serve(demoCounts)
    renderWithQuery(<CountsPage />)

    const h3 = await screen.findByRole("region", { name: "H3 Vendors answer orders in time from their booth" })
    expect(within(h3).getByRole("group", { name: "Accepted" })).toHaveTextContent("67%4 of 6 answered or expired")
    expect(within(h3).getByRole("group", { name: "Time to answer" })).toHaveTextContent("1 min 30 sMedian")
    expect(within(h3).getByRole("group", { name: "Expired" })).toHaveTextContent("17%1 of 6")
    const h4 = section(/^H4 Delivery can be booked reliably/)
    expect(within(h4).getByRole("group", { name: "Booked without staff" })).toHaveTextContent("0%0 of 4 booked")
    expect(within(h4).getByText("Deliveries staff book in the Maxim app, and those the courier hands to staff, don't count as booked without staff.")).toBeInTheDocument()
    expect(within(h4).getByRole("group", { name: "Payment to rider" })).toHaveTextContent("7 min 30 sMedian")
    expect(within(h4).getByRole("group", { name: "Failed" })).toHaveTextContent("33%1 of 3 that ended")
    const h5 = section(/^H5 Organizers want slot prices kept private/)
    expect(within(h5).getByRole("group", { name: "Slot prices for approved vendors only" })).toHaveTextContent("50%1 of 2 events")
  })

  it("shows H6, the baskets across booths, for every order placed and for the paid ones", async () => {
    serve(demoCounts)
    renderWithQuery(<CountsPage />)

    const h6 = await screen.findByRole("region", { name: "H6 Shoppers buy from more than one booth when one basket covers the market" })
    expect(within(h6).getByRole("group", { name: "Orders from 2 or more booths" })).toHaveTextContent("25%2 of 8 orders · 1.38 booths on average")
    expect(within(h6).getByRole("group", { name: "Paid orders from 2 or more booths" })).toHaveTextContent("25%1 of 4 paid orders · 1.5 booths on average")
  })

  it("compares the fee charged with the fare by distance band, and lists each delivered order", async () => {
    serve(demoCounts)
    renderWithQuery(<CountsPage />)

    const fees = await screen.findByRole("region", { name: "Delivery fee against the fare" })
    const bands = within(fees).getByRole("table", { name: "By distance" })
    expect(row(bands, "Up to 2 km")).toHaveTextContent("Up to 2 km−₱51₱50₱45")
    expect(row(bands, "2 to 5 km")).toHaveTextContent("2 to 5 km+₱17.501₱65₱82.50")
    expect(row(bands, "5 to 8 km")).toHaveTextContent("5 to 8 kmNone0NoneNone")
    expect(row(bands, "All")).toHaveTextContent("All+₱6.252₱57.50₱63.75")
    const orders = within(fees).getByRole("table", { name: "Delivered orders, latest first" })
    expect(row(orders, "ORD-0001")).toHaveTextContent("ORD-0001Kalachuchi Weekday Market3.46 km+₱17.50₱65₱82.50")
  })

  it("says what isn't there yet instead of dividing by zero", async () => {
    serve(emptyCounts)
    renderWithQuery(<CountsPage />)

    expect(await screen.findByText("No visits counted yet.")).toBeInTheDocument()
    expect(screen.getByText("No orders yet.")).toBeInTheDocument()
    expect(screen.getByText("No orders answered yet.")).toBeInTheDocument()
    expect(screen.getByText("No baskets yet.")).toBeInTheDocument()
    expect(screen.getByText("No deliveries booked yet.")).toBeInTheDocument()
    expect(screen.getByText("No events yet.")).toBeInTheDocument()
    expect(screen.getByText("No delivered orders yet.")).toBeInTheDocument()
    expect(screen.queryByText(/so this reads 0%/)).not.toBeInTheDocument()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.queryByText(/NaN|Infinity/)).not.toBeInTheDocument()
  })

  it("doesn't say this reads 0% when nothing was booked, only closed as failed from Needs staff", async () => {
    serve({ ...emptyCounts, delivery: { ...emptyCounts.delivery, ended: 1, failed: 1, failedShare: 1 } })
    renderWithQuery(<CountsPage />)

    const h4 = await screen.findByRole("region", { name: "H4 Delivery can be booked reliably" })
    expect(within(h4).getByRole("group", { name: "Booked without staff" })).toHaveTextContent("0 of 0 booked")
    expect(within(h4).queryByText(/so this reads 0%/)).not.toBeInTheDocument()
  })

  it("narrows the counts to one event, marking the old numbers as loading until the new ones arrive", async () => {
    serve(demoCounts)
    renderWithQuery(<CountsPage />)
    await screen.findByRole("region", { name: /^H1 / })
    let answer: (value: unknown) => void = () => {}
    vi.mocked(api.GET).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never)

    await userEvent.selectOptions(screen.getByLabelText("Event"), "Kalachuchi Weekday Market")

    expect(api.GET).toHaveBeenLastCalledWith("/api/admin/counts", { params: { query: { eventId: KALACHUCHI } } })
    expect(vi.mocked(api.GET).mock.calls[0]).toEqual(["/api/admin/counts", { params: { query: {} } }])
    const counts = () => section(/^H1 /).closest("[aria-busy]")
    expect(counts()).toHaveAttribute("aria-busy", "true")
    answer({ data: demoCounts, response: { status: 200 } })
    await vi.waitFor(() => expect(counts()).toHaveAttribute("aria-busy", "false"))
  })

  it("says when it couldn't load", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: undefined, response: { status: 500 } } as never)
    renderWithQuery(<CountsPage />)

    expect(await screen.findByText("We couldn't load the counts. Refresh to try again.")).toBeInTheDocument()
  })
})
