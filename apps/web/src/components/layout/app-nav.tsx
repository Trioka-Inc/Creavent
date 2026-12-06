import type { Icon } from "@phosphor-icons/react"
import {
  CalendarBlankIcon,
  ChartBarIcon,
  CurrencyCircleDollarIcon,
  FileTextIcon,
  FlagIcon,
  MagnifyingGlassIcon,
  PackageIcon,
  ReceiptIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  SquaresFourIcon,
  StorefrontIcon,
  TentIcon,
  TruckIcon,
  UserCircleIcon,
  UsersIcon,
} from "@phosphor-icons/react/dist/ssr"

export type Area = "vendor" | "organizer" | "admin"

export type NavItem = {
  label: string
  /** Shorter label for the phone tab bar. */
  shortLabel?: string
  href: string
  exact?: boolean
  icon: Icon
  /** In the side menu only: the phone tab bar has 5 columns. */
  desktopOnly?: boolean
  /** Part of the event shop: left out while the beta hides it (docs/beta-hidden-features.md). */
  shop?: boolean
}

export const areaLabels: Record<Area, string> = {
  vendor: "Vendor",
  organizer: "Organizer",
  admin: "Admin",
}

// Main menu for each signed-in area (sitemap §5).
export const appNav: Record<Area, NavItem[]> = {
  vendor: [
    { label: "Dashboard", href: "/vendor", exact: true, icon: SquaresFourIcon },
    { label: "Orders", href: "/vendor/orders", icon: ReceiptIcon, shop: true },
    // On phones, reached from the dashboard and Profile (docs/event-shop/02-flows-and-pages.md §3.4).
    { label: "Products", href: "/vendor/products", icon: PackageIcon, desktopOnly: true, shop: true },
    { label: "Browse events", shortLabel: "Browse", href: "/vendor/events", icon: MagnifyingGlassIcon },
    { label: "Applications", href: "/vendor/applications", icon: FileTextIcon },
    // Orders took its place in the phone tab bar (04 §5 Q7). On phones, reached from the dashboard and Profile.
    { label: "Pop-ups", href: "/vendor/popups", icon: TentIcon, desktopOnly: true },
    { label: "Profile", href: "/vendor/profile", icon: StorefrontIcon },
  ],
  organizer: [
    { label: "Dashboard", href: "/organizer", exact: true, icon: SquaresFourIcon },
    { label: "Events", href: "/organizer/events", icon: CalendarBlankIcon },
    { label: "Applications", href: "/organizer/applications", icon: FileTextIcon },
    { label: "Profile", href: "/organizer/profile", icon: UserCircleIcon },
    { label: "Approval", href: "/organizer/approval", icon: ShieldCheckIcon },
  ],
  admin: [
    { label: "Overview", href: "/admin", exact: true, icon: SquaresFourIcon },
    { label: "Deliveries", href: "/admin/deliveries", icon: TruckIcon, shop: true },
    { label: "Counts", href: "/admin/counts", icon: ChartBarIcon, shop: true },
    { label: "Refunds", href: "/admin/refunds", icon: CurrencyCircleDollarIcon, shop: true },
    { label: "Approvals", href: "/admin/approvals", icon: SealCheckIcon },
    { label: "Reports", href: "/admin/reports", icon: FlagIcon },
    { label: "Users", href: "/admin/users", icon: UsersIcon },
    { label: "Events", href: "/admin/events", icon: CalendarBlankIcon },
  ],
}
