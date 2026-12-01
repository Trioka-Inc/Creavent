"use client"

import "maplibre-gl/dist/maplibre-gl.css"
import "./maplibre-map.css"

import { useQuery } from "@tanstack/react-query"
import type { Map as MapLibre, Marker } from "maplibre-gl"
import * as React from "react"

import { SearchInput } from "@/components/ui/search-input"
import { api } from "@/lib/api"
import type { Pin } from "./pin-picker"

// OpenFreeMap: no key and no request limits; MapLibre shows the attribution
// it requires (https://openfreemap.org).
const STYLE = "https://tiles.openfreemap.org/styles/liberty"
// Downtown Davao, where the map opens when there is no pin yet.
const START = { latitude: 7.0731, longitude: 125.6128 }
// --color-brand (src/styles/tokens.css). MapLibre colours its marker with a value, not a variable.
const BRAND = "#c93c17"

const lngLat = (p: Pin): [number, number] => [p.longitude, p.latitude]
const near = (a: Pin, b: Pin) => Math.abs(a.latitude - b.latitude) < 1e-5 && Math.abs(a.longitude - b.longitude) < 1e-5

// The map used without a Google Maps key (docs/architecture.md §8.1), in development
// and production: MapLibre GL JS over OpenFreeMap tiles. A tap places the pin
// (a single-pointer alternative to dragging), and dragging it, by pointer or by
// arrow keys on the focused pin, counts as confirming it (02 P4). A pin set
// elsewhere (search, Use my location) moves the pin and the map there.
export function MapLibreMap({
  center,
  onMove,
  onPick,
  onFail,
}: {
  center: Pin | null
  onMove: (pin: Pin, deliberate: boolean) => void
  onPick: (pin: Pin) => void
  onFail: () => void
}) {
  const el = React.useRef<HTMLDivElement>(null)
  const map = React.useRef<MapLibre | null>(null)
  const marker = React.useRef<Marker | null>(null)
  // Where the pin is now, read when the map loads.
  const current = React.useRef<Pin | null>(center)
  // Bumped when the person moves the pin, which clears the search box.
  const [moved, setMoved] = React.useState(0)
  const handlers = React.useRef({ onMove, onFail })
  React.useEffect(() => {
    handlers.current = { onMove, onFail }
  })

  React.useEffect(() => {
    let live = true
    let settle: ReturnType<typeof setTimeout> | undefined
    // Loaded on demand: the library is large, and only the pin pages need it.
    import("maplibre-gl")
      .then(({ Map, Marker, NavigationControl, setWorkerUrl }) => {
        if (!live || !el.current) return
        // MapLibre looks for its worker next to its own file, which the bundler
        // moves. Point it at the copy the bundler emits instead.
        setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href)
        const start = current.current ?? START
        const m = new Map({ container: el.current, style: STYLE, center: lngLat(start), zoom: current.current ? 17 : 13 })
        m.addControl(new NavigationControl({ showCompass: false }), "bottom-right")
        let loaded = false
        m.on("load", () => (loaded = true))
        // Before the style loads, any error means no map. Later ones are single tiles.
        m.on("error", () => !loaded && handlers.current.onFail())

        const pin = new Marker({ draggable: true, color: BRAND })
        pin.getElement().setAttribute("aria-label", "Map pin. Drag it, or press the arrow keys, to move it.")
        const report = (to: Pin, deliberate: boolean) => {
          current.current = to
          setMoved((n) => n + 1)
          handlers.current.onMove(to, deliberate)
        }
        // Arrow keys move the pin 1 px a press: report once it settles, not per press.
        pin.on("dragend", () => {
          clearTimeout(settle)
          settle = setTimeout(() => {
            const { lat, lng } = pin.getLngLat()
            report({ latitude: lat, longitude: lng }, true)
          }, 250)
        })
        m.on("click", (e) => {
          if (pin.getElement().contains(e.originalEvent.target as Node)) return
          pin.setLngLat(e.lngLat).addTo(m)
          report({ latitude: e.lngLat.lat, longitude: e.lngLat.lng }, false)
        })
        if (current.current) pin.setLngLat(lngLat(current.current)).addTo(m)
        map.current = m
        marker.current = pin
      })
      .catch(() => live && handlers.current.onFail())
    return () => {
      live = false
      clearTimeout(settle)
      map.current?.remove()
    }
  }, [])

  const latitude = center?.latitude
  const longitude = center?.longitude
  React.useEffect(() => {
    if (latitude === undefined || longitude === undefined) return
    const to = { latitude, longitude }
    current.current = to
    const m = map.current
    const pin = marker.current
    if (!m || !pin) return
    const at = pin.getLngLat()
    if (at && near({ latitude: at.lat, longitude: at.lng }, to)) return
    pin.setLngLat(lngLat(to)).addTo(m)
    m.easeTo({ center: lngLat(to), zoom: Math.max(m.getZoom(), 17) })
  }, [latitude, longitude])

  return (
    // Controls sit above the confirm card, which overlaps the map's lower edge,
    // and its buttons are 44 px for fingers.
    <div className="absolute inset-0 [&_.maplibregl-ctrl-bottom-left]:mb-4 [&_.maplibregl-ctrl-bottom-right]:mb-4 [&_.maplibregl-ctrl-group_button]:size-11!">
      {/* Sized, not positioned: MapLibre's own CSS makes it position: relative. */}
      <div ref={el} className="size-full" />
      <PlaceSearch key={moved} onPick={onPick} />
    </div>
  )
}

type Place = { label: string; latitude: number; longitude: number }

// Search through the API, which holds the LocationIQ key. Hidden while the API
// has none: the pin and Use my location still work.
function PlaceSearch({ onPick }: { onPick: (pin: Pin) => void }) {
  const available = useQuery({
    queryKey: ["place-search"],
    staleTime: Infinity,
    // A failed check throws, so it is asked again later instead of hiding search for good.
    queryFn: async () => {
      const res = await api.GET("/api/me/addresses/search", { params: { query: {} } })
      if (!res.data) throw new Error(`GET /api/me/addresses/search failed with ${res.response.status}`)
      return res.data.available
    },
  })
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<Place[] | null>(null)
  // The query the results answer: Enter never picks a result of an older one.
  const [answered, setAnswered] = React.useState("")
  const [failed, setFailed] = React.useState(false)
  // The words in the box now: an answer counts only while it is still for them.
  const current = React.useRef("")
  // The place last picked: its name in the box isn't a new search.
  const picked = React.useRef("")
  // The words last searched: the same words again aren't asked twice.
  const lastAsked = React.useRef("")

  React.useEffect(() => {
    const q = query.trim()
    current.current = query === picked.current ? "" : q
    if (q.length < 3 || query === picked.current) {
      lastAsked.current = ""
      return
    }
    if (q === lastAsked.current) return
    // Half a second after typing stops, so typing stays under the API's limit.
    const timer = setTimeout(async () => {
      lastAsked.current = q
      const search = () => api.GET("/api/me/addresses/search", { params: { query: { q } } }).catch(() => null)
      let res = await search()
      // Over the per-second limit: once more, after its short block.
      if (res?.response.status === 429) {
        await new Promise((r) => setTimeout(r, 600))
        if (q !== current.current) return
        res = await search()
      }
      if (q !== current.current) return
      setFailed(!res?.data)
      setResults(res?.data?.results ?? [])
      setAnswered(q)
    }, 500)
    return () => clearTimeout(timer)
  }, [query])

  if (!available.data) return null

  function pick(place: Place) {
    picked.current = place.label
    setResults(null)
    setQuery(place.label)
    onPick({ latitude: place.latitude, longitude: place.longitude })
  }

  return (
    // Above the map's own controls, so the list covers them.
    <div className="absolute inset-x-3 top-3 z-10">
      <SearchInput
        aria-label="Search a place or street"
        placeholder="Search a place or street"
        autoComplete="off"
        // The API takes up to 200 characters.
        maxLength={200}
        value={query}
        className="shadow-md"
        onChange={(e) => {
          setQuery(e.target.value)
          if (e.target.value.trim().length < 3) setResults(null)
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setResults(null)
          if (e.key !== "Enter") return
          // Enter picks the first place, never submits the form around the map.
          e.preventDefault()
          if (results?.[0] && answered === query.trim()) pick(results[0])
        }}
      />
      {results && (
        <div className="mt-1 overflow-hidden rounded-lg border border-border bg-surface shadow-md">
          <div className="max-h-60 overflow-y-auto">
            {failed || results.length === 0 ? (
              <p role="status" className="p-3 text-sm text-muted">
                {failed ? "Search isn't working right now. Tap the map at your door instead." : "Nothing found. Tap the map at your door instead."}
              </p>
            ) : (
              <ul aria-label="Places">
                {results.map((r, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => pick(r)}
                      className="flex min-h-11 w-full items-center px-4 py-2 text-left text-sm break-words hover:bg-sunken focus-visible:bg-sunken"
                    >
                      {r.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* LocationIQ's free plan asks for a prominent link back (https://locationiq.com/pricing), so it never scrolls away. */}
          <a href="https://locationiq.com" target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center border-t border-border px-4 text-help text-muted">
            Search by LocationIQ.com
          </a>
        </div>
      )}
    </div>
  )
}
