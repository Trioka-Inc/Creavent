import { screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { deliveries } from "@/components/admin-deliveries/fixtures"
import { api } from "@/lib/api"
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
