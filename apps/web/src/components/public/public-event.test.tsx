import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { CanceledNoticeView, NotPublicView, PublicEventView } from "./public-event"
import { card } from "@/components/listing/fixtures"
import { manyVendors, popupEventFixture, publicEventFixture } from "./fixtures"

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

const SUPPORT = "support@creavent.example"

// Feature 6.4: a pop-up's page, with the host block (spec §4.7, §7).
describe("PublicEventView for a pop-up", () => {
  it("shows the host block instead of the organizer, with no vendor count, list or floor plan", () => {
    render(<PublicEventView event={popupEventFixture()} supportEmail={SUPPORT} />)

    const host = screen.getByRole("region", { name: "Hosted by" })
    expect(within(host).getByRole("link", { name: "Lola's Ukay" })).toHaveAttribute("href", "/vendors/lolas-ukay")
    expect(within(host).getByRole("link", { name: /Approved by Creavent/ })).toHaveAttribute("href", "/approved")
    expect(within(host).getByText("Joined Mar 2026 · Sold at 6 Creavent events")).toBeInTheDocument()
    expect(within(host).getByText("Preloved clothing")).toBeInTheDocument()
    expect(within(host).getByText("Tops, denim, jackets, bags")).toBeInTheDocument()
    expect(within(host).getByRole("link", { name: /instagram\.example\.test/ })).toBeInTheDocument()
    expect(within(host).getByRole("link", { name: "See Lola's Ukay's page" })).toHaveAttribute("href", "/vendors/lolas-ukay")
    expect(screen.queryByRole("region", { name: "Organizer" })).not.toBeInTheDocument()
    expect(screen.queryByText(/vendors? confirmed/)).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Who's selling" })).not.toBeInTheDocument()
    expect(screen.getByText(/Something wrong with this pop-up/)).toBeInTheDocument()
  })

  it("hides the badge while the host isn't approved, and the page link when it's down", () => {
    render(<PublicEventView event={popupEventFixture({ host: { ...popupEventFixture().host!, approved: false, slug: null } })} supportEmail={SUPPORT} />)

    const host = screen.getByRole("region", { name: "Hosted by" })
    expect(within(host).queryByText(/Approved by Creavent/)).not.toBeInTheDocument()
    expect(within(host).queryByRole("link", { name: "Lola's Ukay" })).not.toBeInTheDocument()
  })

  it("says a canceled pop-up was called off, with the host's note", () => {
    render(<PublicEventView event={popupEventFixture({ status: "canceled", canceled: { at: "2026-11-20T02:00:00Z", reason: "Pandan Lane Café is closed for a private event." } })} supportEmail={SUPPORT} />)

    expect(screen.getByText("This pop-up was canceled.")).toBeInTheDocument()
    expect(screen.getByText("Note from Lola's Ukay:")).toBeInTheDocument()
    expect(screen.getByText("Pandan Lane Café is closed for a private event.")).toBeInTheDocument()
  })
})

// Feature 4.2: the public view of /events/[slug] (sitemap §3, spec §7).
describe("PublicEventView", () => {
  it("shows the schedule, venue, organizer, and the confirmed vendor count", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)

    expect(screen.getByRole("heading", { level: 1, name: "Matina Night Flea" })).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "When and where" })).getByText("Saturday, Nov 14")).toBeInTheDocument()
    expect(screen.getByText("5 PM to 11 PM")).toBeInTheDocument()
    expect(screen.getByText("Sampaguita Event Grounds")).toBeInTheDocument()
    expect(screen.getByText("3 vendors confirmed")).toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: "Sari-Sari Collective" })[0]).toHaveAttribute("href", "/organizers/sari-sari-collective")
    expect(screen.getAllByRole("link", { name: /Approved by Creavent/ })[0]).toHaveAttribute("href", "/approved")
    expect(screen.getByText("Details updated Tue, Nov 10")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: SUPPORT })).toHaveAttribute("href", `mailto:${SUPPORT}`)
  })

  it("links the type tag to its landing page (docs/seo-plan.md, PR 2)", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)
    expect(screen.getByRole("link", { name: "Flea market" })).toHaveAttribute("href", "/flea-markets")
  })

  it("shows the organizer's initials in an avatar when they have no logo", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)

    expect(within(screen.getByRole("region", { name: "Organizer" })).getByText("SC")).toBeInTheDocument()
  })

  it("gets directions from the address, or from the map pin when there is one", () => {
    const { unmount } = render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)
    expect(screen.getByRole("link", { name: "Get directions" })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=Sampaguita%20Event%20Grounds%2C%20MacArthur%20Highway%2C%20Matina%2C%20Davao%20City",
    )
    unmount()

    render(<PublicEventView event={publicEventFixture({ latitude: 7.06, longitude: 125.59 })} supportEmail={SUPPORT} />)
    expect(screen.getByRole("link", { name: "Get directions" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=7.06%2C125.59")
  })

  it("renders directions and copy link once each, together in the actions that stick to the bottom on phones", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)

    const directions = screen.getByRole("link", { name: "Get directions" })
    const copy = screen.getByRole("button", { name: "Copy link" })
    expect(directions.closest("[data-sticky-bar]")).not.toBeNull()
    expect(directions.closest("[data-sticky-bar]")).toBe(copy.closest("[data-sticky-bar]"))
  })

  it("does not pin actions to the bottom for an ended event, which has no directions", () => {
    render(<PublicEventView event={publicEventFixture({ status: "completed" })} supportEmail={SUPPORT} />)

    expect(screen.getByRole("button", { name: "Copy link" }).closest("[data-sticky-bar]")).toBeNull()
  })

  it("lists vendors with their category and slot, linking those with a page", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)

    const list = screen.getByRole("region", { name: "Who's selling" })
    expect(within(list).getByRole("link", { name: /Lola's Ukay/ })).toHaveAttribute("href", "/vendors/lola-s-ukay")
    expect(within(list).getByText("A-03")).toBeInTheDocument()
    expect(within(list).getByText("Kape Kalinaw")).toBeInTheDocument()
    expect(within(list).queryByRole("link", { name: /Kape Kalinaw/ })).not.toBeInTheDocument()
  })

  it("filters vendors by category", async () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)
    const list = screen.getByRole("region", { name: "Who's selling" })

    await userEvent.click(within(list).getByRole("button", { name: /Vintage/ }))

    expect(within(list).getByText("Second Spin Records")).toBeInTheDocument()
    expect(within(list).queryByText("Lola's Ukay")).not.toBeInTheDocument()
    expect(within(list).getByRole("button", { name: /Vintage/ })).toHaveAttribute("aria-pressed", "true")
  })

  it("shows the first 9 vendors, then all of them", async () => {
    render(<PublicEventView event={publicEventFixture({ vendors: manyVendors })} supportEmail={SUPPORT} />)
    const list = screen.getByRole("region", { name: "Who's selling" })
    expect(within(list).queryByText("Shop 10")).not.toBeInTheDocument()

    await userEvent.click(within(list).getByRole("button", { name: "Show all 12 vendors" }))

    expect(within(list).getByText("Shop 12")).toBeInTheDocument()
  })

  it("says when no vendors are confirmed yet", () => {
    render(<PublicEventView event={publicEventFixture({ vendors: [] })} supportEmail={SUPPORT} />)

    expect(screen.getByText("The vendor list is coming soon.")).toBeInTheDocument()
  })

  it("marks a completed event as ended, without directions", () => {
    render(<PublicEventView event={publicEventFixture({ status: "completed" })} supportEmail={SUPPORT} />)

    expect(screen.getByText(/This market has ended/)).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Get directions" })).not.toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Who sold here" })).toBeInTheDocument()
  })

  it("marks a canceled event, with the organizer's note and no vendor list", () => {
    render(
      <PublicEventView
        event={publicEventFixture({
          status: "canceled",
          vendors: [],
          canceled: { at: "2026-11-11T03:00:00Z", reason: "Typhoon signal 2." },
        })}
        supportEmail={SUPPORT}
      />,
    )

    expect(screen.getByText(/This event is canceled/)).toBeInTheDocument()
    expect(screen.getByText("Typhoon signal 2.")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Who's selling" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Get directions" })).not.toBeInTheDocument()
  })
})

describe("the other public states", () => {
  it("says an event open to vendors isn't public yet", () => {
    render(<NotPublicView />)

    expect(screen.getByRole("heading", { name: "This event isn't public yet" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Log in as a vendor" })).toHaveAttribute("href", "/login")
  })

  it("shows only the name and dates of an event canceled before it was announced (decision Q2)", () => {
    render(
      <CanceledNoticeView
        name="Pasalubong and Handmade Fair"
        startDate="2026-11-20"
        endDate="2026-11-22"
        opensAt="09:00"
        closesAt="17:00"
        canceled={{ at: "2026-11-18T01:00:00Z", reason: "Venue fell through." }}
      />,
    )

    expect(
      screen.getByRole("heading", {
        name: "Pasalubong and Handmade Fair was canceled",
      }),
    ).toBeInTheDocument()
    expect(screen.getByText("Fri, Nov 20 to Sun, Nov 22 · 9 AM to 5 PM daily")).toBeInTheDocument()
    expect(screen.getByText("Venue fell through.")).toBeInTheDocument()
  })
})

// The way into the market's online page (docs/event-shop/02 P3, §3.3).
describe("PublicEventView, Shop online", () => {
  it("offers Shop online while a vendor with a confirmed slot lists products", () => {
    render(<PublicEventView event={publicEventFixture({ shopOnline: true })} supportEmail={SUPPORT} />)

    const card = screen.getByRole("region", { name: "Shop online" })
    expect(within(card).getByText("Shop this market online.")).toBeInTheDocument()
    expect(within(card).getByText("Order from the booths for delivery during market hours, until 1 hour before closing.")).toBeInTheDocument()
    expect(within(card).getByRole("link", { name: "Shop online" })).toHaveAttribute("href", "/events/matina-night-flea/shop")
  })

  it("has no Shop online card without products to show", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)

    expect(screen.queryByRole("region", { name: "Shop online" })).not.toBeInTheDocument()
  })
})

// docs/seo-plan.md, PR 4: what a visitor can expect, from data the event
// already has (mockup SeoExpect).
describe("PublicEventView, What to expect", () => {
  const expectSection = () => screen.getByRole("region", { name: "What to expect" })

  it("lists the vendors by category, the hours, how to get there, and the online shop", () => {
    render(
      <PublicEventView
        event={publicEventFixture({
          shopOnline: true,
          vendors: [...publicEventFixture().vendors, { shopName: "Ukay ni Marco", slug: "ukay-ni-marco", avatarUrl: null, categories: ["Preloved clothing"], slotLabel: "A-04" }],
        })}
        supportEmail={SUPPORT}
      />,
    )

    const s = expectSection()
    expect(within(s).getByText("4 vendors")).toBeInTheDocument()
    expect(within(s).getByText("Preloved clothing: 2 · Vintage: 1 · Food and drinks: 1")).toBeInTheDocument()
    expect(within(s).getByText("Saturday, Nov 14")).toBeInTheDocument()
    expect(within(s).getByText("Open 5 PM to 11 PM")).toBeInTheDocument()
    expect(within(s).getByText("Getting there")).toBeInTheDocument()
    expect(within(s).getByText("Sampaguita Event Grounds, MacArthur Highway, Matina, Davao City. Get directions opens the route in Maps.")).toBeInTheDocument()
    expect(within(s).getByText("Online shop")).toBeInTheDocument()
    // Directions stay a single button, in the summary card (the sticky bar on phones).
    expect(within(s).queryByRole("link")).not.toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: "Get directions" })).toHaveLength(1)
  })

  it("sits after About and before the vendor list", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} />)

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    expect(headings.slice(0, 3)).toEqual(["About", "What to expect", "Who's selling"])
  })

  it("gives the hours of each day of a multi-day market", () => {
    render(<PublicEventView event={publicEventFixture({ startDate: "2026-11-20", endDate: "2026-11-22", opensAt: "09:00", closesAt: "17:00" })} supportEmail={SUPPORT} />)

    const s = expectSection()
    expect(within(s).getByText("Fri, Nov 20 to Sun, Nov 22")).toBeInTheDocument()
    expect(within(s).getByText("Fri, Nov 20: 9 AM to 5 PM")).toBeInTheDocument()
    expect(within(s).getByText("Sat, Nov 21: 9 AM to 5 PM")).toBeInTheDocument()
    expect(within(s).getByText("Sun, Nov 22: 9 AM to 5 PM")).toBeInTheDocument()
  })

  it("leaves out the parts it has no data for", () => {
    render(
      <PublicEventView
        event={publicEventFixture({ vendors: [], startDate: null, endDate: null, opensAt: null, closesAt: null, addressLine: null, city: null })}
        supportEmail={SUPPORT}
      />,
    )

    const s = expectSection()
    expect(within(s).getByText("Sampaguita Event Grounds. Get directions opens the route in Maps.")).toBeInTheDocument()
    expect(within(s).queryByText(/\d+ vendors?$/)).not.toBeInTheDocument()
    expect(within(s).queryByText(/^Open /)).not.toBeInTheDocument()
    expect(within(s).queryByText("Online shop")).not.toBeInTheDocument()
  })

  it("is left out when there is nothing to show", () => {
    render(
      <PublicEventView
        event={publicEventFixture({ vendors: [], startDate: null, endDate: null, opensAt: null, closesAt: null, venueName: null, addressLine: null, city: null })}
        supportEmail={SUPPORT}
      />,
    )

    expect(screen.queryByRole("region", { name: "What to expect" })).not.toBeInTheDocument()
  })

  // Decided 2026-12-06: vendor entry stays private to vendors with a slot.
  it("never shows vendor entry (ingress) details", () => {
    render(<PublicEventView event={publicEventFixture({ shopOnline: true })} supportEmail={SUPPORT} />)

    expect(within(expectSection()).queryByText(/Vendor entry|ingress/i)).not.toBeInTheDocument()
  })

  it("shows a pop-up's hours and place, with no vendor count", () => {
    render(<PublicEventView event={popupEventFixture({ vendors: publicEventFixture().vendors })} supportEmail={SUPPORT} />)

    const s = expectSection()
    expect(within(s).getByText("Saturday, Nov 21")).toBeInTheDocument()
    expect(within(s).getByText("Getting there")).toBeInTheDocument()
    expect(within(s).queryByText(/\d+ vendors?/)).not.toBeInTheDocument()
  })

  it("is left out once the event has ended or is canceled", () => {
    const { unmount } = render(<PublicEventView event={publicEventFixture({ status: "completed" })} supportEmail={SUPPORT} />)
    expect(screen.queryByRole("region", { name: "What to expect" })).not.toBeInTheDocument()
    unmount()

    render(<PublicEventView event={publicEventFixture({ status: "canceled", canceled: { at: "2026-11-11T03:00:00Z", reason: null } })} supportEmail={SUPPORT} />)
    expect(screen.queryByRole("region", { name: "What to expect" })).not.toBeInTheDocument()
  })
})

// docs/seo-plan.md, PR 4: an ended event points to what's next (mockup SeoEnded).
describe("PublicEventView, ended", () => {
  const ended = (overrides = {}) => publicEventFixture({ status: "completed", ...overrides })
  const upcoming = [
    card("Paskong Ukay Night", "2026-12-12"),
    card("Bajada Christmas Bazaar", "2026-12-19", "2026-12-20", { typeName: "Bazaar", typeSlug: "bazaar" }),
    card("New Year Flea", "2027-01-02"),
  ]

  it("says the market has ended", () => {
    render(<PublicEventView event={ended()} supportEmail={SUPPORT} />)

    expect(screen.getByText("This market has ended.")).toBeInTheDocument()
  })

  it("still says a pop-up has ended", () => {
    render(<PublicEventView event={popupEventFixture({ status: "completed" })} supportEmail={SUPPORT} />)

    expect(screen.getByText("This pop-up has ended.")).toBeInTheDocument()
  })

  it("shows the organizer's next 2 upcoming events, with their linked type tags, and the landing page", () => {
    render(<PublicEventView event={ended()} supportEmail={SUPPORT} upcoming={upcoming} />)

    const s = screen.getByRole("region", { name: "Next from Sari-Sari Collective" })
    expect(within(s).getByText("3 upcoming")).toBeInTheDocument()
    expect(within(s).getAllByRole("article")).toHaveLength(2)
    expect(within(s).getByRole("link", { name: "Paskong Ukay Night" })).toHaveAttribute("href", "/events/paskong-ukay-night")
    expect(within(s).getByRole("link", { name: "Bajada Christmas Bazaar" })).toHaveAttribute("href", "/events/bajada-christmas-bazaar")
    expect(within(s).getByRole("link", { name: "Bazaar" })).toHaveAttribute("href", "/bazaars")
    expect(within(s).queryByRole("link", { name: "New Year Flea" })).not.toBeInTheDocument()
    expect(within(s).getByRole("link", { name: "See upcoming flea markets" })).toHaveAttribute("href", "/flea-markets")
    // Between About and the vendor list, where What to expect would be.
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    expect(headings.slice(0, 3)).toEqual(["About", "Next from Sari-Sari Collective", "Who sold here"])
  })

  it("nests no link inside another", () => {
    const { container } = render(<PublicEventView event={ended()} supportEmail={SUPPORT} upcoming={upcoming} />)

    expect(container.querySelectorAll("a a")).toHaveLength(0)
  })

  it("shows only the landing page link when nothing is coming up", () => {
    render(<PublicEventView event={ended()} supportEmail={SUPPORT} upcoming={[]} />)

    expect(screen.queryByRole("heading", { name: /Next from/ })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See upcoming flea markets" })).toHaveAttribute("href", "/flea-markets")
  })

  it("names a pop-up's host, and links to the matching landing page per type", () => {
    const { unmount } = render(
      <PublicEventView event={popupEventFixture({ status: "completed" })} supportEmail={SUPPORT} upcoming={[card("Lola's Ukay at Abreeza", "2026-12-05", "2026-12-05", { isPopup: true })]} />,
    )
    expect(screen.getByRole("region", { name: "Next from Lola's Ukay" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See upcoming pop-ups" })).toHaveAttribute("href", "/pop-ups")
    unmount()

    const second = render(<PublicEventView event={ended({ typeName: "Bazaar", typeSlug: "bazaar" })} supportEmail={SUPPORT} />)
    expect(screen.getByRole("link", { name: "See upcoming bazaars" })).toHaveAttribute("href", "/bazaars")
    second.unmount()

    // A type with no landing page links to the listing.
    render(<PublicEventView event={ended({ typeName: "Night market", typeSlug: "night-market" })} supportEmail={SUPPORT} />)
    expect(screen.getByRole("link", { name: "See upcoming events" })).toHaveAttribute("href", "/")
  })

  it("points nowhere new while the event is still on", () => {
    render(<PublicEventView event={publicEventFixture()} supportEmail={SUPPORT} upcoming={upcoming} />)

    expect(screen.queryByRole("region", { name: /Next from/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /See upcoming/ })).not.toBeInTheDocument()
  })
})
