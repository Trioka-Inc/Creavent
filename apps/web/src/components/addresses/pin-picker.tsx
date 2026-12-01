"use client"

import { barangayLabel, type AddressLocation, type AddressPinSource } from "@creavent/shared"
import { CheckCircleIcon, CrosshairIcon } from "@phosphor-icons/react"
import { useQuery } from "@tanstack/react-query"
import * as React from "react"

import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import { GoogleMap } from "./google-map"
import { MapLibreMap } from "./maplibre-map"

export type Pin = { latitude: number; longitude: number }

// Where the pin is, how it got there, and whether the person confirmed it.
// It is never saved unconfirmed (docs/event-shop/00-overview.md §4).
export type PinState = {
  pin: Pin | null
  source: AddressPinSource | null
  gpsAccuracyM: number | null
  googlePlaceId: string | null
  confirmed: boolean
}

export const emptyPin: PinState = { pin: null, source: null, gpsAccuracyM: null, googlePlaceId: null, confirmed: false }

// A location this rough can't find a door (proposed).
const ROUGH_GPS_M = 100

const round6 = (v: number) => Math.round(v * 1e6) / 1e6

type Located = { kind: "ok"; location: AddressLocation } | { kind: "outside"; message: string }

// The barangay, city and Plus Code the API works out from a pin, read again
// each time the pin settles (02 P4). The address form reads it too.
export function usePinLocation(pin: Pin | null) {
  return useQuery({
    queryKey: ["pin-location", pin?.latitude, pin?.longitude],
    enabled: pin !== null,
    retry: false,
    staleTime: Infinity,
    queryFn: async (): Promise<Located> => {
      const res = await api.POST("/api/me/addresses/locate", { body: pin! })
      if (res.data) return { kind: "ok", location: res.data }
      const message = (res.error as { message?: string } | undefined)?.message
      if (res.response.status === 400 && message) return { kind: "outside", message: `${message}.` }
      throw new Error(`POST /api/me/addresses/locate failed with ${res.response.status}`)
    },
  })
}

// The map pin of an address or a venue (02 P4, 00 §4): search, Use my
// location, or moving the pin, then a confirm. Google Maps when its key is set
// (it needs billing), otherwise MapLibre over OpenFreeMap (docs/architecture.md §8.1).
export function PinPicker({
  value,
  onChange,
  confirmLabel,
  help,
  mapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "",
}: {
  value: PinState
  onChange: (next: PinState) => void
  confirmLabel: string
  help: string
  mapsKey?: string
}) {
  const located = usePinLocation(value.pin)
  const [mapFailed, setMapFailed] = React.useState(false)
  const [finding, setFinding] = React.useState(false)
  const [geoError, setGeoError] = React.useState(false)
  const noMap = mapFailed
  const inArea = located.data?.kind === "ok"

  const move = (pin: Pin, source: AddressPinSource, extra: Partial<PinState> = {}) => {
    setGeoError(false)
    onChange({ pin: { latitude: round6(pin.latitude), longitude: round6(pin.longitude) }, source, gpsAccuracyM: null, googlePlaceId: null, confirmed: false, ...extra })
  }

  function useMyLocation() {
    if (!("geolocation" in navigator)) return setGeoError(true)
    setFinding(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setFinding(false)
        move(coords, "gps", { gpsAccuracyM: Math.ceil(coords.accuracy) })
      },
      () => {
        setFinding(false)
        setGeoError(true)
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 }
    )
  }

  return (
    <div className="flex flex-col">
      <div className="relative h-[45dvh] min-h-64 overflow-hidden bg-sunken md:h-[420px] md:rounded-t-lg">
        {noMap ? (
          <div className="flex h-full items-center p-4">
            <Alert tone="danger">The map didn&apos;t load. Check your connection and try again.</Alert>
          </div>
        ) : mapsKey ? (
          <GoogleMap
            apiKey={mapsKey}
            center={value.pin}
            // Dragging the map (or arrow keys) counts as confirming the pin (02 P4); a zoom doesn't.
            onMove={(pin, deliberate) => move(pin, "drag", { confirmed: deliberate })}
            onPick={(pin, placeId) => move(pin, "search", { googlePlaceId: placeId })}
            onFail={() => setMapFailed(true)}
          />
        ) : (
          <MapLibreMap
            center={value.pin}
            // A drag of the pin (or arrow keys) confirms it; a tap only places it.
            onMove={(pin, deliberate) => move(pin, "drag", { confirmed: deliberate })}
            onPick={(pin) => move(pin, "search")}
            onFail={() => setMapFailed(true)}
          />
        )}
      </div>

      {/* The confirm card sits over the map's lower edge, like a sheet. */}
      <div className="relative -mt-4 flex flex-col gap-3 rounded-t-xl border-x border-b border-border bg-surface px-4 pt-4 pb-4 shadow-up md:rounded-b-lg md:px-5">
        <div role="status" className="flex min-h-11 flex-col justify-center">
          {!value.pin ? (
            <p className="text-sm text-muted">{mapsKey ? "Search, use your location, or move the map to place the pin." : "Tap the map, or use your location, to place the pin."}</p>
          ) : located.isPending ? (
            <p className="text-sm text-muted">Finding the barangay…</p>
          ) : located.data?.kind === "ok" ? (
            <>
              <p className="text-body font-semibold break-words">
                {barangayLabel(located.data.location.barangay)}, {located.data.location.city}
              </p>
              <p className="text-help text-muted">Wrong barangay? Move the pin.</p>
            </>
          ) : located.data?.kind === "outside" ? (
            // The region around it already announces it.
            <Alert tone="danger" role={undefined}>
              {located.data.message}
            </Alert>
          ) : (
            <Alert tone="danger" role={undefined}>
              We couldn&apos;t find the barangay. Check your connection and try again.
            </Alert>
          )}
        </div>

        {geoError && (
          <Alert tone="warning">
            {mapsKey ? "We couldn't get your location. Search for your street, or move the map to your door." : "We couldn't get your location. Tap the map at your door instead."}
          </Alert>
        )}
        {value.source === "gps" && value.gpsAccuracyM !== null && value.gpsAccuracyM > ROUGH_GPS_M && (
          <Alert tone="warning">
            Your location is only accurate to about {value.gpsAccuracyM} m. Move the pin to your door.
          </Alert>
        )}
        <p className="text-help text-muted">{help}</p>

        <div className="flex flex-col gap-2 md:flex-row-reverse md:justify-start">
          {value.confirmed && value.pin ? (
            <p className="flex min-h-11 items-center gap-2 text-label text-success-ink md:mr-auto">
              <CheckCircleIcon aria-hidden="true" weight="fill" className="size-5" />
              Pin confirmed
            </p>
          ) : (
            <Button type="button" disabled={!value.pin || !inArea || noMap} onClick={() => onChange({ ...value, confirmed: true })}>
              {confirmLabel}
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={finding} onClick={useMyLocation}>
            <CrosshairIcon aria-hidden="true" />
            {finding ? "Finding you…" : "Use my location"}
          </Button>
        </div>
      </div>
    </div>
  )
}
