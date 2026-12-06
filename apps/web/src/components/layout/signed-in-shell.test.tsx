import { screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { deliveries } from "@/components/admin-deliveries/fixtures"
import { api } from "@/lib/api"
import { EventShopProvider } from "@/lib/event-shop"
import { renderWithQuery, signedInMe } from "@/test-utils"
import { SignedInShell } from "./signed-in-shell"

vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useRouter: () => ({ replace: vi.fn() }) }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))

// The admin side menu (docs/event-shop/02-flows-and-pages.md §3.4): Deliveries counts those needing staff.
describe("SignedInShell, admin area", () => {
  it("counts the deliveries that need staff on Deliveries, as Approvals and Reports count theirs", async () => {
    const answers: Record<string, unknown> = {
      "/api/me": { ...signedInMe, isAdmin: true },
      "/api/admin/approvals": { items: [] },
      "/api/admin/reports": { items: [], openCount: 0, resolvedCount: 0 },
      "/api/admin/deliveries": deliveries([], { needsStaff: 2 }),
    }
    vi.mocked(api.GET).mockImplementation((async (path: string) => ({ data: answers[path], response: { status: 200 } })) as never)
    renderWithQuery(<SignedInShell area="admin">Page</SignedInShell>)

    const menu = await screen.findByRole("navigation", { name: "Admin menu" })
    expect(await within(menu).findByRole("link", { name: "Deliveries 2" })).toHaveAttribute("href", "/admin/deliveries")
    expect(api.GET).toHaveBeenCalledWith("/api/admin/deliveries", { params: { query: { view: "needs_staff" } } })
  })
})

// The beta hides the event shop (docs/beta-hidden-features.md, items 9 and 14): no orders or deliveries are asked for.
describe("SignedInShell while the event shop is off", () => {
  beforeEach(() => vi.clearAllMocks())

  it("doesn't count deliveries in the admin area", async () => {
    const answers: Record<string, unknown> = {
      "/api/me": { ...signedInMe, isAdmin: true },
      "/api/admin/approvals": { items: [] },
      "/api/admin/reports": { items: [], openCount: 0, resolvedCount: 0 },
    }
    vi.mocked(api.GET).mockImplementation((async (path: string) => ({ data: answers[path], response: { status: 200 } })) as never)
    renderWithQuery(
      <EventShopProvider enabled={false}>
        <SignedInShell area="admin">Page</SignedInShell>
      </EventShopProvider>,
    )

    const menu = await screen.findByRole("navigation", { name: "Admin menu" })
    expect(within(menu).queryByRole("link", { name: /Deliveries/ })).not.toBeInTheDocument()
    await vi.waitFor(() => expect(vi.mocked(api.GET).mock.calls.map((c) => c[0])).toContain("/api/admin/approvals"))
    expect(vi.mocked(api.GET).mock.calls.map((c) => c[0])).not.toContain("/api/admin/deliveries")
  })

  it("doesn't watch for orders in the vendor area", async () => {
    const vendorRole = { role: "vendor" as const, approvalStatus: null, rejectionReason: null, onboardingStep: 4, suspended: false, suspensionReason: null }
    vi.mocked(api.GET).mockImplementation((async (path: string) => ({ data: path === "/api/me" ? { ...signedInMe, roles: [vendorRole] } : undefined, response: { status: 200 } })) as never)
    renderWithQuery(
      <EventShopProvider enabled={false}>
        <SignedInShell area="vendor">Page</SignedInShell>
      </EventShopProvider>,
    )

    expect(await screen.findByText("Page")).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(vi.mocked(api.GET).mock.calls.map((c) => c[0])).not.toContain("/api/vendor/orders")
  })
})
