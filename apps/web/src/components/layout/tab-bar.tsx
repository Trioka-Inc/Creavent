import { cn } from "@/lib/utils"
import type { NavItem } from "./app-nav"
import { NavLink } from "./nav-link"

// `.tabbar`: the vendor's 72px bottom tab bar on phones (design brief §10).
// A count shows as a dot, with the number for screen readers (02 §3.4).
export function TabBar({ label, items, counts = {}, className }: { label: string; items: NavItem[]; counts?: Record<string, string | number>; className?: string }) {
  return (
    <nav
      aria-label={label}
      className={cn(
        "fixed inset-x-0 bottom-0 z-10 grid h-18 grid-cols-5 border-t border-border bg-surface pb-3",
        className
      )}
    >
      {items.map((item) => (
        <NavLink
          key={item.href}
          href={item.href}
          exact={item.exact}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] leading-[14px] font-medium text-muted no-underline data-active:text-ink"
        >
          <span className="relative">
            <item.icon aria-hidden="true" className="size-6" />
            {counts[item.href] !== undefined && <span aria-hidden="true" className="absolute -top-0.5 -right-1 size-2.5 rounded-pill bg-brand ring-2 ring-surface" />}
          </span>
          {item.shortLabel ?? item.label}
          {counts[item.href] !== undefined && <span className="sr-only">, {counts[item.href]} new</span>}
        </NavLink>
      ))}
    </nav>
  )
}
