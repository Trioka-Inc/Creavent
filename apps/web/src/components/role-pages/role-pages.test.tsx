import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { screen, waitFor, within } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { cardFixture } from "@/components/vendor-events/fixtures"
import { api } from "@/lib/api"
import { meQueryKey } from "@/lib/queries"
import { renderWithQuery, signedInMe } from "@/test-utils"

import { ForOrganizersView } from "./for-organizers"
import { ForVendorsView } from "./for-vendors"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))

const vendorMe = { ...signedInMe, roles: [{ role: "vendor", onboardingStep: 4 }] }
const organizerMe = { ...signedInMe, roles: [{ role: "organizer", onboardingStep: 4 }] }

// What the API answers: who is signed in, and the events open to vendors.
function respond(me: object | null, events = [cardFixture(), cardFixture({ slug: "closed-fair", name: "Closed Fair", acceptingApplications: false })]) {
  vi.mocked(api.GET).mockImplementation(((path: string) => {
    if (path === "/api/me") return Promise.resolve(me ? { data: me, response: { status: 200 } } : { data: undefined, response: { status: 401 } })
    if (path === "/api/vendor/events") return Promise.resolve({ data: { events }, response: { status: 200 } })
    throw new Error(`unexpected GET ${path}`)
  }) as never)
}

const hrefs = (name: string) => screen.getAllByRole("link", { name }).map((l) => l.getAttribute("href"))

const faqJson = () => {
  const script = document.querySelector('script[type="application/ld+json"]')
  return JSON.parse(script?.innerHTML ?? "null")
}

beforeEach(() => {
  vi.clearAllMocks()
  respond(null)
})

// /for-vendors (docs/seo-plan.md, PR 3, mockups SeoForVendors and SeoForVendorsIn).
describe("ForVendorsView, signed out", () => {
  it("says what vendors get, with sign-up buttons that pick the vendor role", async () => {
    renderWithQuery(<ForVendorsView count={5} />)

    expect(screen.getByRole("heading", { level: 1, name: "Find markets to sell at, all in one place" })).toBeInTheDocument()
    await waitFor(() => expect(api.GET).toHaveBeenCalledWith("/api/me"))
    expect(hrefs("Sign up as a vendor")).toEqual(["/signup?as=vendor", "/signup?as=vendor", "/signup?as=vendor"])
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login?next=/for-vendors")
    expect(screen.queryByRole("link", { name: "Go to Vendor events" })).not.toBeInTheDocument()
  })

  it("shows only how many markets are looking for vendors, never which ones", async () => {
    renderWithQuery(<ForVendorsView count={5} />)

    const block = screen.getByRole("region", { name: "Markets looking for vendors" })
    expect(within(block).getByText((_, el) => el?.tagName === "P" && el.textContent === "5 markets are looking for vendors now. Sign up as a vendor to see them and apply.")).toBeInTheDocument()
    await waitFor(() => expect(api.GET).toHaveBeenCalledWith("/api/me"))
    expect(api.GET).not.toHaveBeenCalledWith("/api/vendor/events", expect.anything())
    expect(screen.queryByRole("article")).not.toBeInTheDocument()
  })

  it("counts one market, and none", () => {
    const { unmount } = renderWithQuery(<ForVendorsView count={1} />)
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "1 market is looking for vendors now. Sign up as a vendor to see them and apply.")).toBeInTheDocument()
    unmount()

    renderWithQuery(<ForVendorsView count={0} />)
    expect(screen.getByText("No markets are looking for vendors right now. Sign up as a vendor to apply when one opens.")).toBeInTheDocument()
  })

  it("leaves event details out of the server's page even when the browser already knows a vendor", () => {
    const client = new QueryClient()
    client.setQueryData(meQueryKey, vendorMe)
    client.setQueryData(["vendor-events", {}], [cardFixture()])

    const html = renderToString(
      <QueryClientProvider client={client}>
        <ForVendorsView count={5} />
      </QueryClientProvider>,
    )

    expect(html).toContain(">5</span>")
    expect(html).toContain("looking for vendors now. Sign up as a vendor to see them and apply.")
    expect(html).not.toContain("Lanang Holiday Flea")
    expect(html).not.toContain("Lantaw Covered Court")
  })

  it("explains how it works, hosting a pop-up, and selling online, which is coming soon", () => {
    renderWithQuery(<ForVendorsView count={5} />)

    for (const name of ["How it works", "Make your shop profile once", "Apply to markets", "Pay for your slot", "Show up and sell", "Host your own pop-up", "Ready for your next market?"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument()
    }
    const online = screen.getByRole("heading", { name: "Sell online during the market" }).closest("li")!
    expect(within(online).getByText("Coming soon")).toBeInTheDocument()
    // Told as what's coming, not as something vendors can do today (docs/beta-hidden-features.md, item 11).
    expect(within(online).getByText(/^Soon, shoppers will be able to order from your booth/)).toBeInTheDocument()
  })

  it("answers vendors' questions on the page and in FAQ structured data", () => {
    renderWithQuery(<ForVendorsView count={5} />)

    const questions = ["Is it free?", "How do I get a slot?", "How do I pay for my slot?", "What does Approved by Creavent mean?", "Can I host my own pop-up?", "What do I need to apply?"]
    const faq = screen.getByRole("region", { name: "Questions vendors ask" })
    expect(within(faq).getAllByRole("group").map((d) => d.querySelector("summary")?.textContent)).toEqual(questions)
    expect(within(faq).getByText(/^Creavent is free for founding users\./)).toBeInTheDocument()
    expect(within(faq).getByRole("link", { name: "hello@creavent.app" })).toHaveAttribute("href", "mailto:hello@creavent.app")
    expect(within(faq).getByRole("link", { name: "Read what it means" })).toHaveAttribute("href", "/approved")

    const json = faqJson()
    expect(json["@type"]).toBe("FAQPage")
    expect(json.mainEntity.map((q: { name: string }) => q.name)).toEqual(questions)
    expect(json.mainEntity[0].acceptedAnswer.text).toMatch(/^Creavent is free for founding users\./)
  })
})

describe("ForVendorsView, signed in", () => {
  it("shows a vendor the markets taking applications, linking to each and to Vendor events", async () => {
    respond(vendorMe)
    renderWithQuery(<ForVendorsView count={5} />)

    const card = await screen.findByRole("article", { name: "Lanang Holiday Flea" })
    expect(within(card).getByRole("link", { name: "Lanang Holiday Flea" })).toHaveAttribute("href", "/events/lanang-holiday-flea")
    expect(within(card).getByText("Preloved clothing: 5 of 12 spots left")).toBeInTheDocument()
    expect(within(card).getByText("Applications close Thu, Dec 10, 11:59 PM")).toBeInTheDocument()
    expect(screen.queryByRole("article", { name: "Closed Fair" })).not.toBeInTheDocument()
    expect(screen.getByText("1 market is taking applications. Spots left are for your categories.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See all in Vendor events" })).toHaveAttribute("href", "/vendor/events")
  })

  it("sends a vendor to Vendor events instead of sign-up", async () => {
    respond(vendorMe)
    renderWithQuery(<ForVendorsView count={5} />)

    await waitFor(() => expect(hrefs("Go to Vendor events")).toEqual(["/vendor/events", "/vendor/events"]))
    expect(screen.queryByRole("link", { name: "Sign up as a vendor" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Log in" })).not.toBeInTheDocument()
    expect(screen.getByText("Your shop profile is ready. Apply from any market's page.")).toBeInTheDocument()
  })

  it("keeps the public view for someone signed in without the vendor role", async () => {
    respond(organizerMe)
    renderWithQuery(<ForVendorsView count={5} />)

    await waitFor(() => expect(api.GET).toHaveBeenCalledWith("/api/me"))
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "5 markets are looking for vendors now. Sign up as a vendor to see them and apply.")).toBeInTheDocument()
    expect(api.GET).not.toHaveBeenCalledWith("/api/vendor/events", expect.anything())
  })
})

// /for-organizers (docs/seo-plan.md, PR 3, mockup SeoForOrganizers).
describe("ForOrganizersView", () => {
  it("says what organizers get, with sign-up buttons that pick the organizer role", () => {
    render()

    expect(screen.getByRole("heading", { level: 1, name: "Run your market from your phone" })).toBeInTheDocument()
    expect(hrefs("Sign up as an organizer")).toEqual(["/signup?as=organizer", "/signup?as=organizer"])
    for (const name of [
      "Everything for your vendors, in one place",
      "Vendor applications",
      "Documents in one place",
      "Slots and floor plan",
      "Payments you can track",
      "One link to share",
      "How it works",
      "Create your organizer page",
      "Announce",
      "What Approved by Creavent means",
      "Set up your first event",
    ]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument()
    }
    expect(screen.getByRole("link", { name: "Read the full explanation" })).toHaveAttribute("href", "/approved")
  })

  it("answers organizers' questions on the page and in FAQ structured data, with a contact address", () => {
    render()

    const questions = ["Is it free for organizers?", "Do vendors pay through Creavent?", "How do I get Approved by Creavent?", "Can I run a bazaar over several days?", "Who sees what?", "Do I need a computer?"]
    const faq = screen.getByRole("region", { name: "Questions organizers ask" })
    expect(within(faq).getAllByRole("group").map((d) => d.querySelector("summary")?.textContent)).toEqual(questions)
    expect(within(faq).getByText(/^Creavent is free for founding users\./)).toBeInTheDocument()
    expect(hrefs("hello@creavent.app")).toEqual(["mailto:hello@creavent.app", "mailto:hello@creavent.app"])
    expect(faqJson().mainEntity.map((q: { name: string }) => q.name)).toEqual(questions)
  })

  function render() {
    return renderWithQuery(<ForOrganizersView />)
  }
})
