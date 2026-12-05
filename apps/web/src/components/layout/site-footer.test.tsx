import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { SiteFooter } from "./site-footer"

describe("SiteFooter", () => {
  it("links to Terms, Privacy, and Support", () => {
    render(<SiteFooter />)

    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms")
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy")
    expect(screen.getByRole("link", { name: "Support" })).toHaveAttribute("href", "/support")
  })

  it("says what Creavent is, and links to what Approved by Creavent means", () => {
    render(<SiteFooter />)

    expect(screen.getByText("Vendor and exhibitor management, and event discovery. Created by Troika, Inc.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Approved by Creavent" })).toHaveAttribute("href", "/approved")
  })

  it("links to the landing pages and the vendor and organizer pages in a row of its own (docs/seo-plan.md, PR 2 and 3)", () => {
    render(<SiteFooter />)

    const browse = within(screen.getByRole("navigation", { name: "Browse" })).getAllByRole("link")
    expect(browse.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Flea markets", "/flea-markets"],
      ["Bazaars", "/bazaars"],
      ["Pop-ups", "/pop-ups"],
      ["This weekend", "/this-weekend"],
      ["For vendors", "/for-vendors"],
      ["For organizers", "/for-organizers"],
    ])
  })
})
