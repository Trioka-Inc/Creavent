"use client"

import { MapPinIcon } from "@phosphor-icons/react"
import * as React from "react"

import { SearchInput } from "@/components/ui/search-input"
import { cn } from "@/lib/utils"
import type { Pin } from "./pin-picker"

// The bounds of Davao City's barangays (apps/api/data/barangays.geojson).
// Search only answers places inside them (docs/event-shop/00-overview.md §4).
const DAVAO_CITY = { south: 6.960937, west: 125.223472, north: 7.565447, east: 125.681018 }
// Downtown Davao, where the map opens when there is no pin yet.
const START = { latitude: 7.0731, longitude: 125.6128 }

// Only the parts of Google's Maps JavaScript API used here.
type LatLng = { lat(): number; lng(): number }
type MapsMap = {
  addListener(event: string, handler: () => void): void
  getCenter(): LatLng | undefined
  getZoom(): number | undefined
  setZoom(zoom: number): void
  panTo(to: { lat: number; lng: number }): void
}
type Prediction = {
  text: { toString(): string }
  toPlace(): { id: string; location?: LatLng | null; fetchFields(options: { fields: string[] }): Promise<unknown> }
}
type Places = {
  AutocompleteSessionToken: new () => object
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(request: object): Promise<{ suggestions: { placePrediction: Prediction | null }[] }>
  }
}
type Google = {
  maps: {
    importLibrary(name: "maps"): Promise<{ Map: new (el: HTMLElement, options: object) => MapsMap }>
    importLibrary(name: "places"): Promise<Places>
  }
}

declare global {
  interface Window {
    google?: Google
    creaventMapsReady?: () => void
    gm_authFailure?: () => void
  }
}

let loading: Promise<Google> | null = null

// Google's script, once per page.
function loadGoogle(apiKey: string): Promise<Google> {
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google)
  loading ??= new Promise((resolve, reject) => {
    window.creaventMapsReady = () => resolve(window.google!)
    const script = document.createElement("script")
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async&callback=creaventMapsReady`
    script.async = true
    script.onerror = () => {
      loading = null
      reject(new Error("Google Maps didn't load"))
    }
    document.head.append(script)
  })
  return loading
}

const toLatLng = (p: Pin) => ({ lat: p.latitude, lng: p.longitude })
const near = (a: Pin, b: Pin, by: number) => Math.abs(a.latitude - b.latitude) < by && Math.abs(a.longitude - b.longitude) < by

// The map with a pin fixed in its center, and place search (02 P4). Every
// move of the center reports it, with `deliberate` true only after a drag or
// an arrow-key pan: a wheel or pinch zoom that shifts the center moves the
// pin without confirming it. Panning to a search result or the phone's
// location, or a zoom that keeps the center, reports nothing.
export function GoogleMap({
  apiKey,
  center,
  onMove,
  onPick,
  onFail,
}: {
  apiKey: string
  center: Pin | null
  onMove: (pin: Pin, deliberate: boolean) => void
  onPick: (pin: Pin, placeId: string) => void
  onFail: () => void
}) {
  const el = React.useRef<HTMLDivElement>(null)
  const map = React.useRef<MapsMap | null>(null)
  const [places, setPlaces] = React.useState<Places | null>(null)
  const [moving, setMoving] = React.useState(false)
  // Set by a drag or an arrow key, read by the next idle.
  const deliberate = React.useRef(false)
  // Where the pin is now, and where the map is panning on its own.
  const current = React.useRef<Pin | null>(center)
  const panTarget = React.useRef<Pin | null>(null)
  const handlers = React.useRef({ onMove, onFail })
  React.useEffect(() => {
    handlers.current = { onMove, onFail }
  })

  React.useEffect(() => {
    let live = true
    window.gm_authFailure = () => handlers.current.onFail()
    loadGoogle(apiKey)
      .then(async (google) => {
        const [{ Map }, placesLibrary] = await Promise.all([google.maps.importLibrary("maps"), google.maps.importLibrary("places")])
        if (!live || !el.current) return
        const start = current.current ?? START
        panTarget.current = start
        const m = new Map(el.current, {
          center: toLatLng(start),
          zoom: current.current ? 18 : 14,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: "greedy",
          keyboardShortcuts: true,
        })
        m.addListener("dragstart", () => {
          deliberate.current = true
          setMoving(true)
        })
        m.addListener("idle", () => {
          setMoving(false)
          const byPerson = deliberate.current
          deliberate.current = false
          const c = m.getCenter()
          if (!c) return
          const here = { latitude: c.lat(), longitude: c.lng() }
          const target = panTarget.current
          panTarget.current = null
          if (target && near(here, target, 1e-5)) return
          if (current.current && near(here, current.current, 1e-6)) return
          current.current = here
          handlers.current.onMove(here, byPerson)
        })
        map.current = m
        setPlaces(placesLibrary)
      })
      .catch(() => live && handlers.current.onFail())
    return () => {
      live = false
    }
  }, [apiKey])

  const latitude = center?.latitude
  const longitude = center?.longitude
  React.useEffect(() => {
    if (latitude === undefined || longitude === undefined) return
    const to = { latitude, longitude }
    current.current = to
    const m = map.current
    const c = m?.getCenter()
    if (!m || (c && near({ latitude: c.lat(), longitude: c.lng() }, to, 1e-5))) return
    panTarget.current = to
    m.panTo(toLatLng(to))
    if ((m.getZoom() ?? 0) < 17) m.setZoom(18)
  }, [latitude, longitude])

  return (
    <div className="absolute inset-0">
      <p id="map-help" className="sr-only">
        The pin stays in the middle of the map. Move the map with the arrow keys or your finger until the pin is on the door.
      </p>
      <div
        ref={el}
        aria-describedby="map-help"
        className="absolute inset-0"
        onKeyDownCapture={(e) => {
          if (e.key.startsWith("Arrow")) deliberate.current = true
        }}
      />
      {/* The pin lifts while the map moves and settles when it stops. */}
      <MapPinIcon
        aria-hidden="true"
        weight="fill"
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 size-10 -translate-x-1/2 -translate-y-full text-brand drop-shadow-md transition-transform duration-150 ease-out motion-reduce:transition-none",
          moving && "motion-safe:-translate-y-[calc(100%+8px)]"
        )}
      />
      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-pill bg-ink/40" />
      {places && <PlaceSearch places={places} onPick={onPick} />}
    </div>
  )
}

// Place Autocomplete (New): one session token from the first letter typed to
// the place picked, and only the place's location fetched (00 §4, Q16).
function PlaceSearch({ places, onPick }: { places: Places; onPick: (pin: Pin, placeId: string) => void }) {
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<Prediction[] | null>(null)
  const [failed, setFailed] = React.useState(false)
  const token = React.useRef<object | null>(null)
  const asked = React.useRef(0)

  React.useEffect(() => {
    const input = query.trim()
    if (input.length < 3) return
    const ask = ++asked.current
    const timer = setTimeout(async () => {
      token.current ??= new places.AutocompleteSessionToken()
      try {
        const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input,
          sessionToken: token.current,
          locationRestriction: DAVAO_CITY,
          region: "ph",
        })
        if (ask === asked.current) setResults(suggestions.flatMap((s) => (s.placePrediction ? [s.placePrediction] : [])).slice(0, 5))
      } catch {
        if (ask === asked.current) setResults([])
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [query, places])

  async function pick(prediction: Prediction) {
    const place = prediction.toPlace()
    try {
      await place.fetchFields({ fields: ["location"] })
    } catch {
      return setFailed(true)
    }
    // fetchFields ends the session: the next search starts a new one.
    token.current = null
    asked.current += 1
    setFailed(false)
    setResults(null)
    setQuery(prediction.text.toString())
    if (place.location) onPick({ latitude: place.location.lat(), longitude: place.location.lng() }, place.id)
  }

  return (
    <div className="absolute inset-x-3 top-3">
      <SearchInput
        aria-label="Search a place or street"
        placeholder="Search a place or street"
        autoComplete="off"
        value={query}
        className="shadow-md"
        onChange={(e) => {
          setQuery(e.target.value)
          setFailed(false)
          if (e.target.value.trim().length < 3) setResults(null)
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setResults(null)
          if (e.key !== "Enter") return
          // Enter picks the first place, never submits the form around the map.
          e.preventDefault()
          if (results?.[0]) void pick(results[0])
        }}
      />
      {results && (
        <div className="mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface shadow-md">
          {failed && (
            <p role="status" className="p-3 text-sm text-danger-ink">
              We couldn&apos;t open that place. Try again, or move the map to your door.
            </p>
          )}
          {results.length === 0 ? (
            <p role="status" className="p-3 text-sm text-muted">
              Nothing found in Davao City. Move the map to your door instead.
            </p>
          ) : (
            <ul aria-label="Places in Davao City">
              {results.map((r, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => void pick(r)}
                    className="flex min-h-11 w-full items-center px-4 py-2 text-left text-sm break-words hover:bg-sunken focus-visible:bg-sunken"
                  >
                    {r.text.toString()}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
