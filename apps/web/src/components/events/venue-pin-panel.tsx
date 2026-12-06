"use client"

import { barangayLabel, type EventSetup } from "@creavent/shared"
import * as React from "react"
import { toast } from "sonner"

import { emptyPin, PinPicker, usePinLocation, type PinState } from "@/components/addresses/pin-picker"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { useEventShop } from "@/lib/event-shop"
import { SetupPanel } from "./parts"
import { saveError } from "./queries"

// The venue's map pin on the Details tab (docs/event-shop/00-overview.md §4),
// with the same pin picker as delivery addresses. It saves on its own, so it
// never holds up the rest of the details.
export function VenuePinPanel({ setup, onSaved }: { setup: EventSetup; onSaved: (state: EventSetup) => void }) {
  const saved = setup.details.venuePin
  const shop = useEventShop()
  const [editing, setEditing] = React.useState(false)
  const [pin, setPin] = React.useState<PinState>(emptyPin)
  const [landmark, setLandmark] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const located = usePinLocation(editing ? pin.pin : null)
  const ready = pin.confirmed && pin.pin !== null && located.data?.kind === "ok"

  function edit() {
    setPin(saved ? { ...emptyPin, pin: { latitude: saved.latitude, longitude: saved.longitude }, source: "drag", confirmed: true } : emptyPin)
    setLandmark(saved?.landmark ?? "")
    setError(null)
    setEditing(true)
  }

  async function save() {
    if (!ready || !pin.pin) return
    setSaving(true)
    setError(null)
    const res = await api.PUT("/api/organizer/events/{id}/venue-pin", {
      params: { path: { id: setup.id } },
      body: { ...pin.pin, landmark, pinConfirmed: true },
    })
    setSaving(false)
    if (!res.data) return setError(saveError(res.error).message)
    onSaved(res.data)
    setEditing(false)
    toast.success("Venue pin saved")
  }

  return (
    <SetupPanel title="Venue map pin" intro="Riders pick up online orders here, and Get directions on your event page uses it.">
      {editing ? (
        <div className="flex flex-col gap-5">
          <div className="-mx-4 md:mx-0">
            <PinPicker value={pin} onChange={setPin} confirmLabel="This is the venue" help="Put the pin on the venue's entrance, where vendors and riders come in." />
          </div>
          <Field label="Landmark" optional htmlFor="venueLandmark" help="What a rider looks for at the venue.">
            <Input
              id="venueLandmark"
              placeholder="Beside the covered court's main gate"
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return
                // Enter saves the pin, never the details form around it.
                e.preventDefault()
                void save()
              }}
            />
          </Field>
          {error && <Alert tone="danger">{error}</Alert>}
          <p className="text-help text-muted">Save details doesn&apos;t save the pin. Use Save venue pin.</p>
          <div className="flex flex-col gap-2 md:flex-row">
            <Button type="button" disabled={!ready || saving} onClick={save}>
              {saving ? "Saving…" : "Save venue pin"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : saved ? (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Barangay</dt>
            <dd className="break-words">
              {saved.barangay ? barangayLabel(saved.barangay) : "Not worked out yet"}
            </dd>
            {saved.plusCode && (
              <>
                <dt className="text-muted">Plus Code</dt>
                <dd className="font-mono text-mono">{saved.plusCode}</dd>
              </>
            )}
            <dt className="text-muted">Landmark</dt>
            <dd className="break-words">{saved.landmark ?? "None"}</dd>
          </dl>
          <Button type="button" variant="secondary" className="self-start" onClick={edit}>
            Move the pin
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">{shop ? "No pin yet. Online ordering at this event needs it." : "No pin yet."}</p>
          <Button type="button" variant="secondary" className="self-start" onClick={edit}>
            Set the venue pin
          </Button>
        </div>
      )}
    </SetupPanel>
  )
}
