"use client"

import "./mock-api"

import { useSearchParams } from "next/navigation"
import * as React from "react"

import { OrderPage } from "@/components/consumer-orders/order-page"
import { OrdersList } from "@/components/consumer-orders/orders-list"
import { BoothView } from "@/components/market/booth-view"
import { Checkout } from "@/components/ordering/checkout"
import { Container } from "@/components/ui/container"
import { OrdersInbox } from "@/components/vendor-orders/inbox"
import { VendorOrdersProvider } from "@/components/vendor-orders/live"
import { VendorOrderPage } from "@/components/vendor-orders/order-page"
import { addToBasket, basketQuery, clearBasket } from "@/lib/basket"

import { basketItems, datasets, marketEvent, marketVendor, shopName, SLUG, VENDOR, VENDOR_SLUG, type Dataset } from "./fixtures"

const views = ["inbox", "alert", "offline", "vendor-order", "booth", "checkout", "order", "orders"] as const
const states = ["placed", "multi-waiting", "multi-pay", "multi-none", "multi-booth-failed", "accepted", "last-minute", "extended", "checking", "confirming", "failed", "paid", "payment_expired", "declined", "expired", "canceled", "rider_assigned", "picked_up", "delivery_problem", "completed", "not_delivered"] as const
// The vendor's order page states (B6 adds the rider and how it ended).
const vendorStates = ["placed", "accepted", "waiting_for_booths", "declined", "canceled", "rider_assigned", "picked_up", "completed", "not_delivered"] as const

// Dev-only break-ui harness for the ordering screens (docs/event-shop/04 §3):
// the real components, with the API answered by the fixtures (mock-api.ts).
export function Harness() {
  const params = useSearchParams()
  const data = (params.get("data") ?? "demo") as Dataset
  const view = params.get("view") ?? "inbox"
  const state = params.get("state") ?? "placed"
  const href = (next: Record<string, string>) => {
    const s = new URLSearchParams({ data, view, state, ...next })
    if ((next.view ?? view) === "checkout") s.set("items", basketQuery(basketItems((next.data ?? data) as Dataset)).slice("items=".length))
    // Back from Maya's page: the order page checks the payment (03 §2.4.6).
    if ((next.state ?? state) === "checking") s.set("payment", "success")
    return `/dev/orders?${s}`
  }
  // A full load, so each state starts from its first answer.
  const go = (next: Record<string, string>) => () => window.location.assign(href(next))
  // The booth view starts with the whole dataset in the basket.
  React.useEffect(() => {
    if (view !== "booth") return
    clearBasket()
    for (const i of basketItems(data)) addToBasket({ eventSlug: SLUG, eventName: marketEvent(data).name }, { vendorSlug: VENDOR_SLUG, vendorProfileId: VENDOR, shopName: shopName(data) }, i, i.quantity)
  }, [view, data])

  const vendor = view === "inbox" || view === "alert" || view === "offline" || view === "vendor-order"
  return (
    <>
      {vendor ? (
        <VendorOrdersProvider enabled>
          <Container className="py-6">{view === "vendor-order" ? <VendorOrderPage id="0d000000-0000-4000-8000-000000000101" /> : <OrdersInbox />}</Container>
        </VendorOrdersProvider>
      ) : view === "booth" ? (
        <Container className="py-6">
          <BoothView event={marketEvent(data)} vendor={marketVendor(data)} />
        </Container>
      ) : view === "checkout" ? (
        <Container className="py-6">
          <Checkout slug={SLUG} />
        </Container>
      ) : view === "order" ? (
        <OrderPage key={`${data}-${state}`} id="0d000000-0000-4000-8000-000000000101" />
      ) : (
        <OrdersList />
      )}
      <div className="fixed bottom-3 left-1/2 z-[60] flex max-w-[calc(100vw-16px)] -translate-x-1/2 flex-col gap-1 rounded-lg bg-[#e5e5e5] p-1 font-[system-ui] text-[12px] text-[#000] shadow-md">
        {[
          (Object.keys(datasets) as Dataset[]).map((d) => [d, datasets[d], { data: d }] as const),
          views.map((v) => [v, v, { view: v }] as const),
          ...(view === "order" ? [states.map((s) => [s, s, { state: s }] as const)] : []),
          ...(view === "vendor-order" ? [vendorStates.map((s) => [s, s, { state: s }] as const)] : []),
        ].map((row, i) => (
          <div key={i} className="flex gap-1 overflow-x-auto">
            {row.map(([key, label, next]) => (
              <button key={key} type="button" onClick={go(next)} className={`rounded-md px-2 py-1 whitespace-nowrap ${Object.values(next)[0] === { data, view, state }[Object.keys(next)[0] as "data"] ? "bg-[#fff]" : ""}`}>
                {label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
