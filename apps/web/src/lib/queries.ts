"use client"

import type { MeResponse, PublicConfig, RoleType } from "@creavent/shared"
import { useQuery } from "@tanstack/react-query"

import { api } from "./api"

export const meQueryKey = ["me"] as const

// The signed-in user, or null when signed out.
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async (): Promise<MeResponse | null> => {
      const { data, response } = await api.GET("/api/me")
      if (response.status === 401) return null
      if (!data) throw new Error(`GET /api/me failed with ${response.status}`)
      return data
    },
  })
}

export function usePublicConfig() {
  return useQuery({
    queryKey: ["public-config"],
    staleTime: Infinity,
    queryFn: async (): Promise<PublicConfig> => {
      const { data, response } = await api.GET("/api/public-config")
      if (!data) throw new Error(`GET /api/public-config failed with ${response.status}`)
      return data
    },
  })
}

// Onboarding has 4 steps per role (spec §1.1).
export const ONBOARDING_STEPS = 4

export function hasFinishedOnboarding(me: MeResponse, role: RoleType) {
  const r = me.roles.find((x) => x.role === role)
  return (r?.onboardingStep ?? 0) >= ONBOARDING_STEPS
}

// The terms page, coming back to `next` once they are accepted.
export function legalPath(next?: string) {
  return next ? `/account/legal?next=${encodeURIComponent(next)}` : "/account/legal"
}

// Where someone goes right after signing in: the terms first when needed,
// then the page that asked for sign-in, or home.
export function afterSignIn(me: MeResponse, next?: string) {
  return me.needsLegal ? legalPath(next) : (next ?? homePath(me))
}

// Google sign-in comes back to /login, which runs afterSignIn.
export function googleReturn(next?: string) {
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login"
}

// Where a signed-in user lands after logging in.
export function homePath(me: MeResponse): string {
  if (me.needsLegal) return "/account/legal"
  if (me.isAdmin) return "/admin"
  // A user with no role is a shopper (docs/event-shop/00-overview.md §4).
  if (me.roles.length === 0) return "/"
  if (me.roles.some((r) => !hasFinishedOnboarding(me, r.role))) return "/onboarding"
  return me.roles.some((r) => r.role === "vendor") ? "/vendor" : "/organizer"
}
