"use client"

import type { VendorProducts } from "@creavent/shared"
import { useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { api } from "@/lib/api"
import { productsKey } from "./queries"

// "Take orders online" (docs/event-shop/02-flows-and-pages.md P2, 00 §4).
// Turning it on is accepting the Vendor Terms; off stops new orders only.
// The terms line is a draft for the lawyer (04 §5 Q17).
export function TakeOrdersPanel({ catalog }: { catalog: VendorProducts }) {
  const queryClient = useQueryClient()
  const on = catalog.ordersEnabledAt !== null
  const [asking, setAsking] = React.useState(false)
  const [accepted, setAccepted] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const switchId = React.useId()
  const termsId = React.useId()

  async function save(enabled: boolean) {
    setBusy(true)
    const res = await api.PUT("/api/vendor/ordering", { body: enabled ? { enabled, acceptTerms: true } : { enabled } })
    setBusy(false)
    if (!res.data) return setError(saveError(res.error).message)
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, ordersEnabledAt: res.data.ordersEnabledAt })
    setAsking(false)
    setAccepted(false)
    toast.success(enabled ? "You take orders online. Keep Orders open with the sound on during markets." : "New orders stop. Orders already placed carry on.")
  }

  function start() {
    if (!accepted) return setError("Accept the Vendor Terms to take orders online")
    void save(true)
  }

  return (
    <section aria-labelledby={`${switchId}-title`} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 md:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={`${switchId}-title`} className="text-h3">
            <label htmlFor={switchId}>Take orders online</label>
          </h2>
          <p className="text-sm text-muted">
            {on
              ? "Customers can order your listed products during markets where your slot is confirmed."
              : "Off: customers see your products with “Buy at the booth”."}
          </p>
        </div>
        <Switch
          id={switchId}
          className="mt-1"
          // On only once saved: tapping it while off opens (or closes) the Vendor Terms, which wait for a new tick.
          checked={on}
          aria-expanded={on ? undefined : asking}
          disabled={catalog.suspended || busy}
          onCheckedChange={() => {
            setError(null)
            if (on) return void save(false)
            setAsking(!asking)
            setAccepted(false)
          }}
        />
      </div>
      {asking && !on && (
        <div className="flex flex-col gap-4 border-t border-border pt-4">
          <p className="text-body">When a buyer orders from your booth, we share your name, mobile number and booth location with the courier and its rider so they can collect the order.</p>
          <div className="flex items-start gap-3">
            <Checkbox id={termsId} checked={accepted} onCheckedChange={(v) => (setAccepted(v === true), setError(null))} aria-invalid={Boolean(error)} className="mt-0.5" />
            <label htmlFor={termsId} className="text-body">
              I accept the{" "}
              <Link href="/terms" target="_blank" className="underline">
                Vendor Terms
              </Link>
              , and use a buyer&apos;s number only for their order.
            </label>
          </div>
          {error && <p className="text-help text-danger-ink">{error}</p>}
          <Button className="self-start" disabled={busy} onClick={start}>
            Start taking orders
          </Button>
        </div>
      )}
      {on && error && <p className="text-help text-danger-ink">{error}</p>}
    </section>
  )
}
