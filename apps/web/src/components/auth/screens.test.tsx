import { screen } from "@testing-library/react"
import { useRouter, useSearchParams } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery, signedInMe } from "@/test-utils"
import { LoginScreen, SignUpScreen } from "./screens"

vi.mock("next/navigation", () => ({ useRouter: vi.fn(), useSearchParams: vi.fn() }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))
vi.mock("@/lib/auth-client", () => ({ authClient: { signIn: { email: vi.fn(), social: vi.fn() }, signUp: { email: vi.fn() } } }))

const replace = vi.fn()
const config = { termsVersion: "1", privacyVersion: "1", minimumAge: 18, supportEmail: "support@creavent.example", googleSignIn: false }
const vendor = { role: "vendor" as const, approvalStatus: null, rejectionReason: null, onboardingStep: 4, suspended: false, suspensionReason: null }

function serve(me: object | null, query = "") {
  vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams(query) as never)
  vi.mocked(api.GET).mockImplementation((async (path: string) =>
    path === "/api/me"
      ? me
        ? { data: me, response: { status: 200 } }
        : { data: undefined, response: { status: 401 } }
      : { data: config, response: { status: 200 } }) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ replace } as never)
})

describe("LoginScreen", () => {
  it("sends someone already signed in home, as after Google sign-in", async () => {
    serve({ ...signedInMe, roles: [vendor] })
    renderWithQuery(<LoginScreen />)

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/vendor"))
  })

  it("sends someone already signed in to the page that asked for sign-in", async () => {
    serve(signedInMe, "next=%2Faccount")
    renderWithQuery(<LoginScreen />)

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/account"))
  })

  it("asks someone signed in with Google for the terms first, keeping where they were going", async () => {
    serve({ ...signedInMe, needsLegal: true }, "next=%2Fevents%2Fa")
    renderWithQuery(<LoginScreen />)

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/account/legal?next=%2Fevents%2Fa"))
  })

  it("shows the form to someone signed out", async () => {
    serve(null)
    renderWithQuery(<LoginScreen />)

    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })
})

describe("SignUpScreen", () => {
  it.each([
    ["", "Shop"],
    ["for=shop", "Shop"],
    ["as=vendor", "Sell"],
    ["as=organizer", "Run events"],
  ])("with %s pre-selects %s", (query, choice) => {
    serve(null, query)
    renderWithQuery(<SignUpScreen />)

    expect(screen.getByRole("radio", { name: choice })).toBeChecked()
  })
})
