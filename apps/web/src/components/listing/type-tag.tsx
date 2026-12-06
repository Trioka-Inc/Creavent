import Link from "next/link"

import { Badge, badgeVariants } from "@/components/ui/badge"
import { landingPathForType } from "@/lib/landing"
import { cn } from "@/lib/utils"

// The event type tag ("Flea market"), linking to its landing page when the
// type has one (docs/seo-plan.md, PR 2). It sits above a card's stretched
// link, and its tap area reaches 44px tall.
export function TypeTag({ name, slug }: { name: string; slug: string }) {
  const href = landingPathForType(slug)
  if (!href) return <Badge dot={false}>{name}</Badge>
  return (
    <Link
      href={href}
      className={cn(
        badgeVariants({ dot: false }),
        "relative z-10 underline underline-offset-2 before:absolute before:inset-x-0 before:-inset-y-2.5 hover:decoration-2",
      )}
    >
      {name}
    </Link>
  )
}
