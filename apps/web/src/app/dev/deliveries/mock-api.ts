import { delivery, list, type Dataset } from "./fixtures"

// The data boundary for the staff delivery harness (dev only): /api/* answered from the fixtures while the
// page is /dev/deliveries. Imported before anything that creates the API client, which keeps a reference to
// fetch. Staff steps answer like a refused step, so nothing changes.
if (typeof window !== "undefined") {
  const real = window.fetch.bind(window)
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }))

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (!window.location.pathname.startsWith("/dev/deliveries")) return real(input, init)
    const params = new URLSearchParams(window.location.search)
    const d = (params.get("data") ?? "demo") as Dataset
    const state = params.get("state") ?? "needs_staff"
    const request = input instanceof Request ? input : new Request(new URL(String(input), window.location.origin), init)
    const url = new URL(request.url)
    if (url.pathname === "/api/admin/deliveries") return json(list(d, url.searchParams.get("view") ?? "needs_staff"))
    if (url.pathname.endsWith("/actions")) return json({ statusCode: 409, error: "Conflict", message: "Not in the harness" }, 409)
    if (url.pathname.startsWith("/api/admin/deliveries/")) return json(delivery(d === "empty" ? "demo" : d, state))
    return json({ statusCode: 404, error: "Not Found", message: "Not in the harness" }, 404)
  }
}

export {}
