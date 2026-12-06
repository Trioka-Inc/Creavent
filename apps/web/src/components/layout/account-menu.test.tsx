import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { ShellUser } from "@/lib/shell-user"
import { EventShopProvider } from "@/lib/event-shop"
import { renderWithQuery } from "@/test-utils"
import { AccountMenu } from "./account-menu"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }))

const user = (roles: ShellUser["roles"], isAdmin = false): ShellUser => ({ name: "Maria Santos", initials: "MS", roles, isAdmin, avatarUrl: null })

async function open(u: ShellUser) {
  renderWithQuery(<AccountMenu user={u} />)
  await userEvent.click(screen.getByRole("button", { name: "Account menu, Maria Santos" }))
}

describe("AccountMenu", () => {
  it("links to the dashboard of each role the user has", async () => {
    await open(user(["vendor", "organizer"]))

    expect(screen.getByRole("menuitem", { name: "Vendor dashboard" })).toHaveAttribute("href", "/vendor")
    expect(screen.getByRole("menuitem", { name: "Organizer dashboard" })).toHaveAttribute("href", "/organizer")
    expect(screen.queryByRole("menuitem", { name: /Become/ })).not.toBeInTheDocument()
  })

  it("offers the missing role instead of its dashboard", async () => {
    await open(user(["vendor"]))

    expect(screen.getByRole("menuitem", { name: "Vendor dashboard" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Organizer dashboard" })).not.toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Become an organizer" })).toHaveAttribute("href", "/onboarding?role=organizer")
  })

  it("links admins to the admin area", async () => {
    await open(user([], true))

    expect(screen.getByRole("menuitem", { name: "Admin" })).toHaveAttribute("href", "/admin")
  })

  // The top bar cuts a long name short or hides it, so the full name stays in
  // the button's name and is the first line of the menu.
  it("keeps a long name whole for screen readers and at the top of the menu", async () => {
    const name = "Maria Concepcion Villanueva-Santos de los Reyes Tiangge Davao Owner"
    renderWithQuery(<AccountMenu user={{ name, initials: "MO", roles: ["vendor", "organizer"] }} />)

    await userEvent.click(screen.getByRole("button", { name: `Account menu, ${name}` }))

    expect(within(screen.getByRole("menu")).getByText(name)).toBeInTheDocument()
  })

  it("always has Account and Log out", async () => {
    await open(user([]))

    expect(screen.getByRole("menuitem", { name: "Account" })).toHaveAttribute("href", "/account")
    expect(screen.getByRole("menuitem", { name: "Log out" })).toBeInTheDocument()
  })

  // Any signed-in user can order (docs/event-shop/02-flows-and-pages.md §3.4).
  it("has Your orders above Account", async () => {
    await open(user([]))

    const items = screen.getAllByRole("menuitem").map((i) => i.textContent)
    expect(screen.getByRole("menuitem", { name: "Your orders" })).toHaveAttribute("href", "/orders")
    expect(items.indexOf("Your orders")).toBe(items.indexOf("Account") - 1)
  })
})

// The beta hides the event shop (docs/beta-hidden-features.md, item 7).
describe("AccountMenu while the event shop is off", () => {
  it("leaves out Your orders", async () => {
    renderWithQuery(
      <EventShopProvider enabled={false}>
        <AccountMenu user={user(["vendor"])} />
      </EventShopProvider>,
    )
    await userEvent.click(screen.getByRole("button", { name: "Account menu, Maria Santos" }))

    expect(screen.getByRole("menuitem", { name: "Account" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Your orders" })).not.toBeInTheDocument()
  })
})
