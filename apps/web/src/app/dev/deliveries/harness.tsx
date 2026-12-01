"use client"

import "./mock-api"

import { useSearchParams } from "next/navigation"

import { DeliveriesConsole } from "@/components/admin-deliveries/console"
import { DeliveryPage } from "@/components/admin-deliveries/delivery-page"
import { DELIVERY_ID } from "@/components/admin-deliveries/fixtures"
import { Container } from "@/components/ui/container"

import { datasets, states, views, type Dataset } from "./fixtures"

// Dev-only break-ui harness for the staff delivery screens: the real components, with the API answered by
// these fixtures (mock-api.ts).
export function Harness() {
  const params = useSearchParams()
  const data = (params.get("data") ?? "demo") as Dataset
  const view = params.get("view") ?? "console"
  const state = params.get("state") ?? "needs_staff"
  const href = (next: Record<string, string>) => `/dev/deliveries?${new URLSearchParams({ data, view, state, ...next })}`
  // A full load, so each state starts from its first answer.
  const go = (next: Record<string, string>) => () => window.location.assign(href(next))
  return (
    <>
      <Container className="py-6">{view === "delivery" ? <DeliveryPage key={`${data}-${state}`} id={DELIVERY_ID} /> : <DeliveriesConsole key={data} />}</Container>
      <div className="fixed bottom-3 left-1/2 z-[60] flex max-w-[calc(100vw-16px)] -translate-x-1/2 flex-col gap-1 rounded-lg bg-[#e5e5e5] p-1 font-[system-ui] text-[12px] text-[#000] shadow-md">
        {[
          (Object.keys(datasets) as Dataset[]).map((d) => [d, datasets[d], { data: d }] as const),
          views.map((v) => [v, v, { view: v }] as const),
          ...(view === "delivery" ? [states.map((s) => [s, s, { state: s }] as const)] : []),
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
