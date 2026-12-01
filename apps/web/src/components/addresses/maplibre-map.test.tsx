import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { MapLibreMap } from "./maplibre-map"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn() } }))

// A stand-in for MapLibre GL JS, with only what the map uses.
type LngLat = { lng: number; lat: number }
// The map and pin the component made last.
const made = {} as { map: FakeMap; marker: FakeMarker }

class FakeMap {
  options: Record<string, unknown>
  handlers: Record<string, (e?: unknown) => void> = {}
  easeTo = vi.fn()
  addControl = vi.fn()
  remove = vi.fn()
  constructor(options: Record<string, unknown>) {
    this.options = options
    made.map = this
  }
  on(type: string, fn: (e?: unknown) => void) {
    this.handlers[type] = fn
    return this
  }
  getZoom() {
    return 13
  }
}

class FakeMarker {
  options: Record<string, unknown>
  handlers: Record<string, () => void> = {}
  lngLat: LngLat | null = null
  onMap = false
  element = document.createElement("div")
  constructor(options: Record<string, unknown>) {
    this.options = options
    made.marker = this
  }
  on(type: string, fn: () => void) {
    this.handlers[type] = fn
    return this
  }
  setLngLat(to: [number, number] | LngLat) {
    this.lngLat = Array.isArray(to) ? { lng: to[0], lat: to[1] } : { lng: to.lng, lat: to.lat }
    return this
  }
  getLngLat() {
    return this.lngLat!
  }
  addTo() {
    this.onMap = true
    return this
  }
  getElement() {
    return this.element
  }
}

vi.mock("maplibre-gl", () => ({ Map: FakeMap, Marker: FakeMarker, NavigationControl: class {}, setWorkerUrl: vi.fn() }))

const props = () => ({ onMove: vi.fn(), onPick: vi.fn(), onFail: vi.fn() })
const tap = (lngLat: LngLat, target: EventTarget = document.body) => act(() => made.map.handlers.click!({ lngLat, originalEvent: { target } }))

function searchAnswers(available: boolean, results = [{ label: "Roxas Avenue, Poblacion District, Davao City", latitude: 7.0734, longitude: 125.6125 }]) {
  vi.mocked(api.GET).mockImplementation((async (_path: string, init: { params: { query: { q?: string } } }) => ({
    data: { available, results: init.params.query.q ? results : [] },
    response: { status: 200 },
  })) as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  searchAnswers(false)
  made.map = undefined as never
  made.marker = undefined as never
})

// The map for pins without a Google Maps key (docs/architecture.md §8.1): MapLibre GL
// JS with OpenFreeMap tiles, a draggable pin and a tap to place it.
describe("MapLibreMap", () => {
  it("opens OpenFreeMap's map over downtown Davao, with its attribution and no pin until one is placed", async () => {
    renderWithQuery(<MapLibreMap center={null} {...props()} />)

    await waitFor(() => expect(made.map).toBeDefined())
    expect(made.map.options).toMatchObject({ style: "https://tiles.openfreemap.org/styles/liberty", center: [125.6128, 7.0731] })
    expect(made.map.options.attributionControl).not.toBe(false)
    // A draggable default marker, which MapLibre also moves with the arrow keys when focused.
    expect(made.marker.options).toMatchObject({ draggable: true })
    expect(made.marker.options.element).toBeUndefined()
    expect(made.marker.onMap).toBe(false)
  })

  it("places the pin where the map is tapped, waiting for a confirm", async () => {
    const p = props()
    renderWithQuery(<MapLibreMap center={null} {...p} />)
    await waitFor(() => expect(made.map.handlers.click).toBeDefined())

    tap({ lng: 125.59, lat: 7.06 })

    expect(made.marker.onMap).toBe(true)
    expect(made.marker.lngLat).toEqual({ lng: 125.59, lat: 7.06 })
    expect(p.onMove).toHaveBeenCalledWith({ latitude: 7.06, longitude: 125.59 }, false)
  })

  it("ignores a tap on the pin itself", async () => {
    const p = props()
    renderWithQuery(<MapLibreMap center={{ latitude: 7.06, longitude: 125.59 }} {...p} />)
    await waitFor(() => expect(made.map.handlers.click).toBeDefined())

    tap({ lng: 125.5901, lat: 7.0601 }, made.marker.element)

    expect(p.onMove).not.toHaveBeenCalled()
  })

  it("reports a drag of the pin, by pointer or arrow keys, as deliberate once it settles", async () => {
    const p = props()
    renderWithQuery(<MapLibreMap center={{ latitude: 7.06, longitude: 125.59 }} {...p} />)
    await waitFor(() => expect(made.marker.handlers.dragend).toBeDefined())

    made.marker.setLngLat([125.6, 7.07])
    act(() => made.marker.handlers.dragend!())
    made.marker.setLngLat([125.61, 7.08])
    act(() => made.marker.handlers.dragend!())

    await waitFor(() => expect(p.onMove).toHaveBeenCalledWith({ latitude: 7.08, longitude: 125.61 }, true))
    expect(p.onMove).toHaveBeenCalledTimes(1)
  })

  it("moves the pin and the map to a pin set elsewhere (Use my location), and stays put for its own moves", async () => {
    const client = new QueryClient()
    const ui = (center: { latitude: number; longitude: number } | null) => (
      <QueryClientProvider client={client}>
        <MapLibreMap center={center} {...props()} />
      </QueryClientProvider>
    )
    const { rerender } = render(ui(null))
    await waitFor(() => expect(made.map).toBeDefined())

    rerender(ui({ latitude: 7.1, longitude: 125.63 }))

    expect(made.marker.lngLat).toEqual({ lng: 125.63, lat: 7.1 })
    expect(made.map.easeTo).toHaveBeenCalledWith({ center: [125.63, 7.1], zoom: 17 })

    made.marker.setLngLat([125.6000004, 7.0700004])
    rerender(ui({ latitude: 7.07, longitude: 125.6 }))
    expect(made.map.easeTo).toHaveBeenCalledTimes(1)
  })

  it("says the map failed when its style can't load", async () => {
    const p = props()
    renderWithQuery(<MapLibreMap center={null} {...p} />)
    await waitFor(() => expect(made.map.handlers.error).toBeDefined())

    act(() => made.map.handlers.error!())

    expect(p.onFail).toHaveBeenCalled()
  })

  it("keeps going after a tile error once the map has loaded", async () => {
    const p = props()
    renderWithQuery(<MapLibreMap center={null} {...p} />)
    await waitFor(() => expect(made.map.handlers.load).toBeDefined())

    act(() => made.map.handlers.load!())
    act(() => made.map.handlers.error!())

    expect(p.onFail).not.toHaveBeenCalled()
  })

  describe("place search", () => {
    it("is hidden while the API has no LocationIQ key", async () => {
      renderWithQuery(<MapLibreMap center={null} {...props()} />)

      await waitFor(() => expect(api.GET).toHaveBeenCalledWith("/api/me/addresses/search", { params: { query: {} } }))
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
    })

    it("finds places through the API and moves the pin to the one picked, crediting LocationIQ", async () => {
      searchAnswers(true)
      const p = props()
      renderWithQuery(<MapLibreMap center={null} {...p} />)
      const user = userEvent.setup()

      await user.type(await screen.findByRole("searchbox", { name: "Search a place or street" }), "roxas")
      await user.click(await screen.findByRole("button", { name: "Roxas Avenue, Poblacion District, Davao City" }))

      expect(api.GET).toHaveBeenCalledWith("/api/me/addresses/search", { params: { query: { q: "roxas" } } })
      expect(p.onPick).toHaveBeenCalledWith({ latitude: 7.0734, longitude: 125.6125 })
      expect(screen.getByRole("searchbox")).toHaveValue("Roxas Avenue, Poblacion District, Davao City")
      // The picked place's name in the box doesn't start another search.
      await new Promise((r) => setTimeout(r, 500))
      expect(screen.queryByRole("list", { name: "Places" })).not.toBeInTheDocument()
      expect(api.GET).toHaveBeenCalledTimes(2)
    })

    it("takes at most 200 characters, as the API does", async () => {
      searchAnswers(true)
      renderWithQuery(<MapLibreMap center={null} {...props()} />)

      expect(await screen.findByRole("searchbox")).toHaveAttribute("maxLength", "200")
    })

    it("credits LocationIQ under the results, and says when nothing is found", async () => {
      searchAnswers(true, [])
      renderWithQuery(<MapLibreMap center={null} {...props()} />)

      await userEvent.type(await screen.findByRole("searchbox"), "zzzz")

      expect(await screen.findByText("Nothing found. Tap the map at your door instead.")).toBeInTheDocument()
      expect(screen.getByRole("link", { name: "Search by LocationIQ.com" })).toHaveAttribute("href", "https://locationiq.com")
    })

    it("drops an answer that arrives after the query got shorter than 3 letters", async () => {
      searchAnswers(true)
      let answer: (v: unknown) => void = () => {}
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const box = await screen.findByRole("searchbox")
      vi.mocked(api.GET).mockImplementation((() => new Promise((r) => (answer = r))) as never)
      const user = userEvent.setup()

      await user.type(box, "roxas")
      await waitFor(() => expect(api.GET).toHaveBeenCalledWith("/api/me/addresses/search", { params: { query: { q: "roxas" } } }))
      await user.clear(box)
      await user.type(box, "ro")
      await act(async () => answer({ data: { available: true, results: [{ label: "Roxas Avenue", latitude: 7.07, longitude: 125.61 }] }, response: { status: 200 } }))

      expect(screen.queryByRole("list", { name: "Places" })).not.toBeInTheDocument()
    })

    it("shows an answer for the words in the box, and only for them, whatever was typed meanwhile", async () => {
      searchAnswers(true)
      const answers: Record<string, (v: unknown) => void> = {}
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const box = await screen.findByRole("searchbox")
      vi.mocked(api.GET).mockImplementation(((_path: string, init: { params: { query: { q: string } } }) => new Promise((r) => (answers[init.params.query.q] = r))) as never)
      const reply = (q: string, label: string) =>
        act(async () => answers[q]!({ data: { available: true, results: [{ label, latitude: 7.07, longitude: 125.61 }] }, response: { status: 200 } }))
      const user = userEvent.setup()

      // "roxas" is asked; a letter typed and deleted within half a second asks nothing new.
      await user.type(box, "roxas")
      await waitFor(() => expect(answers.roxas).toBeDefined())
      await user.type(box, "x{Backspace}")
      await reply("roxas", "Roxas Avenue")
      expect(await screen.findByRole("button", { name: "Roxas Avenue" })).toBeInTheDocument()

      // "roxasx" is asked, then the box goes back to "roxas": the "roxasx" answer is not shown.
      await user.type(box, "x")
      await waitFor(() => expect(answers.roxasx).toBeDefined())
      await user.type(box, "{Backspace}")
      await reply("roxasx", "Roxasx Street")
      expect(screen.queryByRole("button", { name: "Roxasx Street" })).not.toBeInTheDocument()
    })

    it("picks with Enter only a result for what is in the box now", async () => {
      searchAnswers(true)
      const p = props()
      renderWithQuery(<MapLibreMap center={null} {...p} />)
      const user = userEvent.setup()
      const box = await screen.findByRole("searchbox")

      await user.type(box, "rox")
      await screen.findByRole("button", { name: /Roxas Avenue/ })
      await user.type(box, "as ave{Enter}")

      expect(p.onPick).not.toHaveBeenCalled()
    })

    it("asks again whether search is set up after the check failed, instead of hiding it for good", async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      vi.mocked(api.GET).mockResolvedValueOnce({ data: undefined, error: { message: "Too Many Requests" }, response: { status: 429 } } as never)
      const ui = () => (
        <QueryClientProvider client={client}>
          <MapLibreMap center={null} {...props()} />
        </QueryClientProvider>
      )
      const { unmount } = render(ui())
      await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(1))
      unmount()
      searchAnswers(true)

      render(ui())

      expect(await screen.findByRole("searchbox")).toBeInTheDocument()
    })

    it("asks only after typing pauses for about half a second", async () => {
      searchAnswers(true)
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const user = userEvent.setup()

      await user.type(await screen.findByRole("searchbox"), "roxas")
      await new Promise((r) => setTimeout(r, 300))
      expect(api.GET).not.toHaveBeenCalledWith("/api/me/addresses/search", { params: { query: { q: "roxas" } } })

      await waitFor(() => expect(api.GET).toHaveBeenCalledWith("/api/me/addresses/search", { params: { query: { q: "roxas" } } }))
    })

    it("doesn't ask again for the same words", async () => {
      searchAnswers(true)
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const user = userEvent.setup()
      const box = await screen.findByRole("searchbox")

      await user.type(box, "roxas")
      await screen.findByRole("button", { name: /Roxas Avenue/ })
      await user.type(box, "  ")
      await new Promise((r) => setTimeout(r, 700))

      const calls = vi.mocked(api.GET).mock.calls as unknown as [string, { params: { query: { q?: string } } }][]
      expect(calls.filter(([, init]) => init.params.query.q)).toHaveLength(1)
    })

    it("tries once more after the API says too many searches", async () => {
      searchAnswers(true)
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const box = await screen.findByRole("searchbox")
      vi.mocked(api.GET).mockResolvedValueOnce({ data: undefined, error: { message: "Too Many Requests" }, response: { status: 429 } } as never)

      await userEvent.type(box, "roxas")

      expect(await screen.findByRole("button", { name: /Roxas Avenue/ }, { timeout: 3000 })).toBeInTheDocument()
      expect(screen.queryByText(/Search isn't working/)).not.toBeInTheDocument()
    })

    it("clears the search box when the pin is moved by a tap", async () => {
      searchAnswers(true)
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const user = userEvent.setup()
      await user.type(await screen.findByRole("searchbox"), "roxas")
      await user.click(await screen.findByRole("button", { name: /Roxas Avenue/ }))
      expect(screen.getByRole("searchbox")).toHaveValue("Roxas Avenue, Poblacion District, Davao City")

      tap({ lng: 125.59, lat: 7.06 })

      expect(await screen.findByRole("searchbox")).toHaveValue("")
    })

    it("says when search isn't working", async () => {
      searchAnswers(true)
      renderWithQuery(<MapLibreMap center={null} {...props()} />)
      const box = await screen.findByRole("searchbox")
      vi.mocked(api.GET).mockResolvedValue({ data: undefined, error: { message: "Search isn't working right now" }, response: { status: 503 } } as never)

      await userEvent.type(box, "roxas")

      expect(await screen.findByText("Search isn't working right now. Tap the map at your door instead.")).toBeInTheDocument()
    })
  })
})
