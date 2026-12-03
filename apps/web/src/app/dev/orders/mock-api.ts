import { addresses, consumerOrder, inbox, orderingStatus, quote, vendorOrderFor, type Dataset } from "./fixtures"

// The data boundary for the break-ui harness (dev only): /api/* answered from
// the fixtures while the page is /dev/orders. Imported before anything that
// creates the API client, which keeps a reference to fetch.
if (typeof window !== "undefined") {
  const real = window.fetch.bind(window)
  let inboxCalls = 0
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }))

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (!window.location.pathname.startsWith("/dev/orders")) return real(input, init)
    const params = new URLSearchParams(window.location.search)
    const d = (params.get("data") ?? "demo") as Dataset
    const view = params.get("view") ?? "inbox"
    const state = params.get("state") ?? "placed"
    const request = input instanceof Request ? input : new Request(new URL(String(input), window.location.origin), init)
    const url = new URL(request.url)
    const path = url.pathname

    if (path === "/api/me") return json({ id: "00000000-0000-4000-8000-000000000001", fullName: "Rina Villanueva", email: "rina@example.com", phone: d === "empty" ? null : "+639000000003", avatarUrl: null, isAdmin: false, needsLegal: false, hasPassword: true, roles: [] })
    if (path === "/api/public-config") return json({ termsVersion: "x", privacyVersion: "x", minimumAge: 18, supportEmail: "support@creavent.example", googleSignIn: true })
    if (path === "/api/me/addresses") return json({ addresses: addresses(d) })
    if (path === "/api/vendor/products") return json({ products: [], categories: [], suspended: false, ordersEnabledAt: null })
    if (path.endsWith("/ordering")) return json(orderingStatus(d))
    if (path.endsWith("/orders/quote")) return request.json().then((body: { items?: { productId: string; quantity: number }[] }) => json(quote(d, body.items ?? [])))
    if (path === "/api/vendor/orders") {
      inboxCalls += 1
      if (view === "offline" && inboxCalls > 1) return Promise.reject(new TypeError("Failed to fetch"))
      // The alert opens for orders a refresh brings, never on the first answer.
      if (url.searchParams.get("view") === "done") return json({ ...inbox("empty"), orders: [] })
      return json(view === "alert" && inboxCalls === 1 ? inbox("empty") : inbox(d))
    }
    if (path.startsWith("/api/vendor/orders/")) return json(view === "vendor-order" && state !== "placed" ? vendorOrderFor(d, state) : inbox(d === "empty" ? "demo" : d).orders[0])
    if (path === "/api/orders") return json({ serverTime: new Date().toISOString(), orders: d === "empty" ? [] : ["multi-waiting", "placed", "accepted", "paid", "payment_expired", "declined", "expired", "canceled"].map((s, i) => ({ ...consumerOrder(d, s), id: `0d000000-0000-4000-8000-00000000050${i}`, number: `MKT-00${50 + i}` })) })
    // The harness never leaves for Maya: Pay answers like a refused attempt.
    if (path.endsWith("/pay")) return json({ statusCode: 409, error: "Conflict", message: "Not in the harness" }, 409)
    if (path.startsWith("/api/orders/")) return json(consumerOrder(d, state))
    return json({ statusCode: 404, error: "Not Found", message: "Not in the harness" }, 404)
  }
}

export {}
