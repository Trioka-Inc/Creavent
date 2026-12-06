"use client"

import type { ApprovalStatus, MeResponse } from "@creavent/shared"
import type * as React from "react"

import { toShellUser, type ShellUser } from "@/lib/shell-user"
import { useApprovalQueue, useNeedsStaffCount, useReportGroups } from "@/components/admin/queries"
import { SuspendedNotice } from "@/components/moderation/notices"
import { useWaitingCount } from "@/components/organizer-applications/queries"
import { useLiveOrders, VendorOrdersProvider } from "@/components/vendor-orders/live"
import { useEventShop } from "@/lib/event-shop"
import { AppShell } from "./app-shell"
import type { Area } from "./app-nav"
import { PublicHeader } from "./public-header"
import { SessionGate } from "./session-gate"
import { SiteFooter } from "./site-footer"

const approvalLabels: Record<ApprovalStatus, string> = {
  not_submitted: "Not submitted",
  pending_review: "Pending",
  approved: "Approved",
  rejected: "Rejected",
}

// Shown (hidden) in the shell while the session loads.
const loadingUser: ShellUser = { name: "", initials: "", roles: [] }

// Side menu badges, keyed by menu link (sitemap §5).
function countsFor(me: MeResponse | undefined): Record<string, string | number> {
  const status = me?.roles.find((r) => r.role === "organizer")?.approvalStatus
  return status ? { "/organizer/approval": approvalLabels[status] } : {}
}

// The admin menu's Deliveries, Approvals and Reports counts (sitemap §5, docs/event-shop/02-flows-and-pages.md §3.4).
function AdminShell({ me, children }: { me: MeResponse | undefined; children: React.ReactNode }) {
  const shop = useEventShop()
  const { data: needsStaff } = useNeedsStaffCount(Boolean(me?.isAdmin) && shop)
  const { data: queue } = useApprovalQueue(Boolean(me?.isAdmin))
  const { data: reports } = useReportGroups("open", Boolean(me?.isAdmin))
  const counts = {
    ...(needsStaff ? { "/admin/deliveries": needsStaff } : {}),
    ...(queue?.length ? { "/admin/approvals": queue.length } : {}),
    ...(reports?.openCount ? { "/admin/reports": reports.openCount } : {}),
  }
  return (
    <AppShell area="admin" user={me ? toShellUser(me) : loadingUser} counts={counts}>
      {children}
    </AppShell>
  )
}

// The organizer menu's Applications count: applications waiting for review.
function OrganizerShell({ me, children }: { me: MeResponse | undefined; children: React.ReactNode }) {
  const isOrganizer = Boolean(me?.roles.some((r) => r.role === "organizer"))
  const { data: waiting } = useWaitingCount(isOrganizer)
  const counts = { ...countsFor(me), ...(waiting ? { "/organizer/applications": waiting } : {}) }
  return (
    <AppShell area="organizer" user={me ? toShellUser(me) : loadingUser} counts={counts}>
      <SuspendedNotice me={me} role="organizer" />
      {children}
    </AppShell>
  )
}

// The vendor area watches for orders on every page, so a new one opens the
// full-screen alert wherever the vendor is (docs/event-shop/02-flows-and-pages.md P6).
function VendorShell({ me, children }: { me: MeResponse | undefined; children: React.ReactNode }) {
  const shop = useEventShop()
  return (
    <VendorOrdersProvider enabled={Boolean(me?.roles.some((r) => r.role === "vendor")) && shop}>
      <VendorMenu me={me}>{children}</VendorMenu>
    </VendorOrdersProvider>
  )
}

function VendorMenu({ me, children }: { me: MeResponse | undefined; children: React.ReactNode }) {
  const waiting = useLiveOrders()?.inbox?.openCount
  return (
    <AppShell area="vendor" user={me ? toShellUser(me) : loadingUser} counts={{ ...countsFor(me), ...(waiting ? { "/vendor/orders": waiting } : {}) }}>
      <SuspendedNotice me={me} role="vendor" />
      {children}
    </AppShell>
  )
}

// The vendor, organizer, and admin areas: signed-in users with that role.
export function SignedInShell({ area, children }: { area: Area; children: React.ReactNode }) {
  return (
    <SessionGate area={area}>
      {(me) =>
        area === "admin" ? (
          <AdminShell me={me}>{children}</AdminShell>
        ) : area === "organizer" ? (
          <OrganizerShell me={me}>{children}</OrganizerShell>
        ) : (
          <VendorShell me={me}>{children}</VendorShell>
        )
      }
    </SessionGate>
  )
}

// Pages for any signed-in user: the public header with the account menu.
export function SignedInPage({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate>
      {(me) => (
        <div className="flex min-h-dvh flex-col">
          <PublicHeader user={me ? toShellUser(me) : loadingUser} />
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </div>
      )}
    </SessionGate>
  )
}
