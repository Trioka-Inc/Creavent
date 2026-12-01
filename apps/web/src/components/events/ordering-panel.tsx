"use client"

import type { EventSetup } from "@creavent/shared"
import * as React from "react"
import { toast } from "sonner"

import { Switch } from "@/components/ui/switch"
import { api } from "@/lib/api"
import { SetupPanel } from "./parts"
import { saveError } from "./queries"

// "Let shoppers order at this event" (docs/event-shop/00-overview.md §4), on by
// default. It saves at once; turning it off stops new orders only.
export function OrderingPanel({ setup, onSaved }: { setup: EventSetup; onSaved: (state: EventSetup) => void }) {
  const [busy, setBusy] = React.useState(false)
  const id = React.useId()
  const on = setup.ordering.enabled

  async function save(enabled: boolean) {
    setBusy(true)
    const res = await api.PUT("/api/organizer/events/{id}/ordering", { params: { path: { id: setup.id } }, body: { enabled } })
    setBusy(false)
    if (!res.data) return toast.error(saveError(res.error).message)
    onSaved(res.data)
    toast.success(enabled ? "Shoppers can order at this event during market hours." : "New orders stop. Orders already placed carry on.")
  }

  return (
    <SetupPanel title="Online ordering" intro="Shoppers order from the booths on your market's online page during market hours, for delivery.">
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor={id} className="text-label">
          Let shoppers order at this event
        </label>
        <Switch id={id} checked={on} disabled={busy} onCheckedChange={save} />
      </div>
      {!setup.details.venuePin && <p className="text-help text-warning-ink">Ordering also needs the venue&apos;s map pin.</p>}
    </SetupPanel>
  )
}
