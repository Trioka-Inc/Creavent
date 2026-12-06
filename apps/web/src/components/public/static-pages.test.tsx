import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { ApprovedView, LegalView, SupportView } from "./static-pages"

const SUPPORT = "support@creavent.example"

// Feature 4.6 (sitemap §3, mockups Approved, Terms, Support).
describe("ApprovedView (/approved)", () => {
  it("says what the review checks, what it doesn't mean, and what to do before paying", () => {
    render(<ApprovedView supportEmail={SUPPORT} />)

    expect(screen.getByRole("heading", { level: 1, name: 'What "Approved by Creavent" means' })).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "What we check" })).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "What it doesn't mean" })).getByText(/It isn't a guarantee/)).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "What it doesn't mean" })).getByText(/doesn't hold or process payments/)).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Before you pay for a slot" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: SUPPORT })).toHaveAttribute("href", `mailto:${SUPPORT}`)
    expect(screen.queryByText(/verified/i)).not.toBeInTheDocument()
  })

  it("explains the badge on pop-up hosts: reviewed pages or a past sale, and no promise the pop-up happens", () => {
    render(<ApprovedView supportEmail={SUPPORT} />)

    const hosts = screen.getByRole("region", { name: "On pop-up hosts" })
    expect(within(hosts).getByText(/We reviewed the shop's social pages/)).toBeInTheDocument()
    expect(within(hosts).getByText(/already sold at a completed event on Creavent/)).toBeInTheDocument()
    expect(within(hosts).getByText(/isn't a promise the pop-up takes place/)).toBeInTheDocument()
  })
})

describe("LegalView (/terms, /privacy)", () => {
  const terms = () => render(<LegalView kind="terms" version="2026-12-05" minimumAge={18} supportEmail={SUPPORT} />)
  const privacy = () => render(<LegalView kind="privacy" version="2026-12-05" minimumAge={18} supportEmail={SUPPORT} />)
  const section = (name: string) => within(screen.getByRole("region", { name }))

  it("shows the terms with their current version, and no placeholder notice", () => {
    terms()

    expect(screen.getByRole("heading", { level: 1, name: "Terms of use" })).toBeInTheDocument()
    expect(screen.getByText("Version of Sat, Dec 5, 2026")).toBeInTheDocument()
    expect(screen.queryByText(/placeholder|legal review/i)).not.toBeInTheDocument()
    expect(section("Who can use Creavent").getByText(/18 or older to create an account/)).toBeInTheDocument()
    const documents = within(screen.getByRole("navigation", { name: "Legal documents" }))
    expect(documents.getByRole("link", { name: "Privacy notice" })).toHaveAttribute("href", "/privacy")
    expect(documents.getByRole("link", { name: "Terms of use" })).toHaveAttribute("aria-current", "page")
    const contents = screen.getByRole("navigation", { name: "On this page" })
    expect(within(contents).getByRole("link", { name: "Slot payments" })).toHaveAttribute("href", "#payments")
  })

  // For the beta, online orders are described as coming soon (docs/beta-hidden-features.md, item 17).
  it("says online orders and delivery are coming soon, and what slot payments are", () => {
    terms()

    expect(section("Slot payments").getByText(/doesn't hold, process, or guarantee slot payments/)).toBeInTheDocument()
    const orders = section("Online orders and delivery")
    expect(orders.getByText(/coming soon/)).toBeInTheDocument()
    expect(orders.getByText(/Before they start, we'll publish updated terms, including the Vendor Terms/)).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Vendor Terms for online orders" })).not.toBeInTheDocument()
    expect(screen.queryByText(/accepts or declines before you pay/)).not.toBeInTheDocument()
  })

  it("shows the privacy notice, with no placeholder notice, including what is public", () => {
    privacy()

    expect(screen.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeInTheDocument()
    expect(screen.queryByText(/placeholder|legal review/i)).not.toBeInTheDocument()
    expect(section("What is public").getByText(/phone number, email, applications, documents, and payments are never public/)).toBeInTheDocument()
  })

  // For the beta, nothing is collected or shared for orders (docs/beta-hidden-features.md, item 18).
  it("says what is collected and which services hold it, with online orders coming soon", () => {
    privacy()

    expect(section("What we collect").getByText(/Online orders and delivery are coming soon/)).toBeInTheDocument()
    expect(screen.queryByText(/delivery addresses, with the map pin/)).not.toBeInTheDocument()
    expect(screen.queryByText(/courier/)).not.toBeInTheDocument()
    expect(screen.queryByText(/basket/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Maya/)).not.toBeInTheDocument()
    const services = section("Services we use")
    for (const name of [/Vercel/, /Render/, /Supabase/, /Cloudflare/, /Resend/]) expect(services.getByText(name)).toBeInTheDocument()
    expect(services.getByText(/outside the Philippines/)).toBeInTheDocument()
    expect(section("Cookies and your browser").getByText(/no advertising or third-party analytics trackers/)).toBeInTheDocument()
  })

  it("says how long data is kept, and the rights under the Data Privacy Act", () => {
    privacy()

    const records = section("How long we keep it")
    expect(records.getByText(/90 days after the event date/)).toBeInTheDocument()
    expect(records.getByText(/Backups are deleted after 30 days/)).toBeInTheDocument()
    const rights = section("Your rights")
    expect(rights.getByText(/National Privacy Commission/)).toBeInTheDocument()
    expect(rights.getByRole("link", { name: SUPPORT })).toHaveAttribute("href", `mailto:${SUPPORT}`)
  })
})

describe("SupportView (/support)", () => {
  it("gives the support email for questions, reports, refunds, and deleting an account", () => {
    render(<SupportView supportEmail={SUPPORT} />)

    expect(screen.getByRole("heading", { level: 1, name: "Support" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Write an email" })).toHaveAttribute("href", `mailto:${SUPPORT}`)
    expect(screen.getByRole("heading", { name: "Report an event or user" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Payments and refunds" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Delete your account" })).toBeInTheDocument()
  })
})
