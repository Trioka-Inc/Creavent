"use client"

import type { RoleType } from "@creavent/shared"
import { useRouter, useSearchParams } from "next/navigation"
import * as React from "react"

import { afterSignIn, useMe, usePublicConfig } from "@/lib/queries"
import { safeNext } from "@/lib/safe-next"
import { LoginForm } from "./login-form"
import { ResetPasswordForm } from "./reset-password-form"
import { SignUpForm } from "./sign-up-form"
import { VerifyEmailResult } from "./verify-email-result"

// Client wrappers for the sign-in pages: they read the query string, so each
// page renders them inside a Suspense boundary.

function roleParam(value: string | null): RoleType | null {
  return value === "vendor" || value === "organizer" ? value : null
}

// ?for=shop or ?as=vendor|organizer pre-select the choice. Shop is the default.
export function SignUpScreen() {
  const params = useSearchParams()
  const config = usePublicConfig()
  const initialRole = (params.get("for") === "shop" ? null : roleParam(params.get("as"))) ?? "shop"
  return (
    <>
      <SignUpForm initialRole={initialRole} next={safeNext(params.get("next"))} googleSignIn={config.data?.googleSignIn ?? false} />
    </>
  )
}

export function LoginScreen() {
  const params = useSearchParams()
  const config = usePublicConfig()
  const router = useRouter()
  const { data: me } = useMe()
  const next = safeNext(params.get("next"))

  // Google sign-in comes back here (login-form.tsx), so someone already
  // signed in goes on, as after a password login.
  React.useEffect(() => {
    if (me) router.replace(afterSignIn(me, next))
  }, [me, next, router])

  return (
    <>
      <LoginForm googleSignIn={config.data?.googleSignIn ?? false} next={next} />
    </>
  )
}

export function VerifyEmailScreen() {
  const params = useSearchParams()
  return <VerifyEmailResult error={params.get("error")} role={roleParam(params.get("role"))} next={safeNext(params.get("next"))} />
}

export function ResetPasswordScreen() {
  const params = useSearchParams()
  return <ResetPasswordForm token={params.get("token")} error={params.get("error")} />
}
