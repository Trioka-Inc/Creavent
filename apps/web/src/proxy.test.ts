// @vitest-environment node
import { NextRequest } from "next/server"
import { afterEach, describe, expect, it } from "vitest"
import { config, proxy } from "./proxy"

// What the API is sent: Next.js passes request headers changed by the proxy on to the /api rewrite.
function forwarded(res: Response, name: string) {
  return res.headers.get(`x-middleware-request-${name}`)
}

describe("proxy", () => {
  afterEach(() => {
    delete process.env.PROXY_SECRET
  })

  it("runs on the API routes only", () => {
    expect(config.matcher).toBe("/api/:path*")
  })

  it("sends the API the visitor's address and the secret", () => {
    process.env.PROXY_SECRET = "a-proxy-secret-of-at-least-32-characters"
    const res = proxy(
      new NextRequest("https://creavent.test/api/me", {
        headers: { "x-forwarded-for": "203.0.113.5, 112.198.0.7" },
      }),
    )

    expect(forwarded(res, "x-creavent-client-ip")).toBe("112.198.0.7")
    expect(forwarded(res, "x-creavent-proxy-secret")).toBe("a-proxy-secret-of-at-least-32-characters")
  })

  it("sends nothing extra without a secret", () => {
    const res = proxy(
      new NextRequest("https://creavent.test/api/me", {
        headers: { "x-forwarded-for": "112.198.0.7" },
      }),
    )

    expect(forwarded(res, "x-creavent-client-ip")).toBeNull()
    expect(forwarded(res, "x-creavent-proxy-secret")).toBeNull()
  })
})
