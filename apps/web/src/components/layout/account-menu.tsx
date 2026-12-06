"use client"

import { useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { authClient } from "@/lib/auth-client"
import { meQueryKey } from "@/lib/queries"
import type { ShellUser } from "@/lib/shell-user"
import { cn } from "@/lib/utils"
import { useEventShop } from "@/lib/event-shop"

// Account menu (sitemap §5): a dashboard link for each role (and Admin for
// admins), Account, a "Become a ..." entry for each missing role, Log out.
// The name beside the avatar is cut short (or hidden where `nameClassName`
// says), so the menu starts with it in full.
export function AccountMenu({ user, nameClassName = "md:block" }: { user: ShellUser; nameClassName?: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const shop = useEventShop()

  async function logOut() {
    await authClient.signOut()
    // Not clear(): that detaches mounted observers (the header), which then
    // never learn the user is gone. Mark the session signed out, drop the rest.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meQueryKey[0] })
    queryClient.setQueryData(meQueryKey, null)
    router.replace("/")
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2 px-1 md:px-2" aria-label={`Account menu, ${user.name}`}>
          <Avatar>
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
            <AvatarFallback>{user.initials}</AvatarFallback>
          </Avatar>
          <span className={cn("hidden max-w-48 truncate", nameClassName)}>{user.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="px-3 py-2 text-label break-words text-ink">{user.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.roles.includes("vendor") && (
          <DropdownMenuItem asChild>
            <Link href="/vendor">Vendor dashboard</Link>
          </DropdownMenuItem>
        )}
        {user.roles.includes("organizer") && (
          <DropdownMenuItem asChild>
            <Link href="/organizer">Organizer dashboard</Link>
          </DropdownMenuItem>
        )}
        {user.isAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/admin">Admin</Link>
          </DropdownMenuItem>
        )}
        {(user.roles.length > 0 || user.isAdmin) && <DropdownMenuSeparator />}
        {shop && (
          <DropdownMenuItem asChild>
            <Link href="/orders">Your orders</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href="/account">Account</Link>
        </DropdownMenuItem>
        {!user.roles.includes("vendor") && (
          <DropdownMenuItem asChild>
            <Link href="/onboarding?role=vendor">Become a vendor</Link>
          </DropdownMenuItem>
        )}
        {!user.roles.includes("organizer") && (
          <DropdownMenuItem asChild>
            <Link href="/onboarding?role=organizer">Become an organizer</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={logOut}>Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
