import { demoCounts, emptyCounts, worstCounts } from "@/components/admin-counts/fixtures"

export const datasets = { demo: demoCounts, empty: emptyCounts, worst: worstCounts }
export type Dataset = keyof typeof datasets

// /api/admin/counts answered from the fixtures while the page is /dev/counts (dev only). Imported before
// anything that creates the API client, which keeps a reference to fetch.
if (typeof window !== "undefined") {
  const real = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin)
    if (!window.location.pathname.startsWith("/dev/counts") || url.pathname !== "/api/admin/counts") return real(input, init)
    const data = datasets[(new URLSearchParams(window.location.search).get("data") ?? "demo") as Dataset] ?? demoCounts
    return Promise.resolve(new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } }))
  }
}
