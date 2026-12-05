"use client"

import type { PublicVendorPage, VendorDashboard } from "@creavent/shared"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import * as React from "react"

import { VendorDashboardPage } from "@/components/applications/vendor-dashboard"
import { AppShell } from "@/components/layout/app-shell"
import { hostApproval } from "@/components/popups/fixtures"
import { popupsKey } from "@/components/popups/queries"
import { EditProduct, NewProduct } from "@/components/products/product-form"
import { ProductsPage } from "@/components/products/products-page"
import { productsKey } from "@/components/products/queries"
import { VendorPageView } from "@/components/public/vendor-page"
import { datasets, nudgeEvent, toPublic, type Dataset } from "./fixtures"

const views = ["list", "new", "edit", "vendor", "dashboard"] as const
type View = (typeof views)[number]
const labels: Record<Dataset, string> = { demo: "Demo data", worst: "Worst case", empty: "Empty", one: "One", hundred: "100 products" }

// break-ui harness for the products screens: the real components, with the
// query cache filled from a fixture instead of the API. Dev only.
export function WorstCase() {
  const params = useSearchParams()
  const data = (params.get("data") ?? "demo") as Dataset
  const view = (params.get("view") ?? "list") as View
  const catalog = datasets[data] ?? datasets.demo
  const client = React.useMemo(() => {
    const c = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    c.setQueryData(productsKey, catalog)
    c.setQueryData(["vendor-dashboard"], {
      needsAction: [],
      applications: [],
      nextEvent: null,
      productsNudge: { eventName: data === "worst" ? nudgeEvent.worst : nudgeEvent.demo },
      openEvents: [],
    } satisfies VendorDashboard)
    c.setQueryData([...popupsKey, "summary"], { host: hostApproval({ status: "approved" }), upcoming: [], total: 0 })
    return c
  }, [catalog, data])
  const page: PublicVendorPage = {
    tags: [],
    vendor: {
      id: "7e0c7b2a-3f4d-4c8e-9a1b-2c3d4e5f6a7b",
      shopName: "Lola's Ukay",
      slug: "lolas-ukay",
      avatarUrl: null,
      categories: ["Preloved clothing", "Handmade and crafts"],
      description: "Hand-picked preloved tops and denim.",
      products: null,
      city: "Davao City",
      socialLinks: [],
      photos: [],
      joinedAt: "2026-03-01T00:00:00Z",
      eventsSoldAt: 0,
    },
    next: null,
    upcoming: [],
    sold: [],
    catalog: catalog.products.filter((p) => p.isActive).map(toPublic),
  }
  const href = (next: Partial<{ data: Dataset; view: View }>) => `/dev/products?data=${next.data ?? data}&view=${next.view ?? view}`

  return (
    <QueryClientProvider client={client} key={data}>
      {view === "vendor" ? (
        <main className="mx-auto w-full max-w-[1264px] px-4 py-6 md:px-8 md:py-12">
          <VendorPageView page={page} supportEmail="support@creavent.example" />
        </main>
      ) : (
        <AppShell area="vendor" user={{ name: "Lola Reyes", initials: "LR", roles: ["vendor"] }}>
          {view === "list" && <ProductsPage />}
          {view === "new" && <NewProduct />}
          {view === "edit" && (catalog.products[0] ? <EditProduct id={catalog.products[0].id} /> : <p>No product to edit in this dataset.</p>)}
          {view === "dashboard" && <VendorDashboardPage />}
        </AppShell>
      )}
      <div className="fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100vw-16px)] -translate-x-1/2 flex-col gap-1 rounded-lg bg-[#e5e5e5] p-1 font-[system-ui] text-[12px] text-[#000] shadow-md md:bottom-3">
        <div className="flex gap-1 overflow-x-auto">
          {(Object.keys(labels) as Dataset[]).map((d) => (
            <Link key={d} href={href({ data: d })} className={`rounded-md px-2 py-1 whitespace-nowrap no-underline ${d === data ? "bg-[#fff]" : ""}`}>
              {labels[d]}
            </Link>
          ))}
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {views.map((v) => (
            <Link key={v} href={href({ view: v })} className={`rounded-md px-2 py-1 whitespace-nowrap no-underline ${v === view ? "bg-[#fff]" : ""}`}>
              {v}
            </Link>
          ))}
        </div>
      </div>
    </QueryClientProvider>
  )
}
