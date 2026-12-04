import { NextResponse, type NextRequest } from "next/server"

// When the web app runs outside Render's private network (on Vercel), the API sees our host's public
// address instead of the visitor's. This sends the visitor's address along with PROXY_SECRET, which the API
// checks before it believes it (apps/api/src/auth/trusted-proxy.ts). The right-most X-Forwarded-For entry
// is the one our host's own edge wrote: Vercel replaces the header, Render appends to it.
export function proxy(request: NextRequest) {
  const secret = process.env.PROXY_SECRET
  const visitor = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()
  if (!secret || !visitor) return NextResponse.next()

  const headers = new Headers(request.headers)
  headers.set("x-creavent-client-ip", visitor)
  headers.set("x-creavent-proxy-secret", secret)
  return NextResponse.next({ request: { headers } })
}

export const config = { matcher: "/api/:path*" }
