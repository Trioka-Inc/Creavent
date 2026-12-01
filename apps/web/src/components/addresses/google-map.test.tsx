import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GoogleMap } from "./google-map"

// A stand-in for Google's Maps JavaScript API, with only what the map uses.
let listeners: Record<string, () => void>
let center: { lat: number; lng: number }
let panTo: ReturnType<typeof vi.fn<(p: { lat: number; lng: number }) => void>>
let fetchSuggestions: ReturnType<typeof vi.fn>
let fetchFields: ReturnType<typeof vi.fn>
let tokens: object[]

class FakeMap {
  constructor(_el: HTMLElement, options: { center: { lat: number; lng: number } }) {
    center = options.center
  }
  addListener(event: string, fn: () => void) {
    listeners[event] = fn
  }
  getCenter() {
    return { lat: () => center.lat, lng: () => center.lng }
  }
  getZoom() {
    return 18
  }
  setZoom() {}
  panTo(p: { lat: number; lng: number }) {
    panTo(p)
  }
}

function fakeGoogle(fail = false) {
  ;(window as unknown as { google: object }).google = {
    maps: {
      importLibrary: async (name: string) => {
        if (fail) throw new Error("not authorized")
        if (name === "maps") return { Map: FakeMap }
        return {
          AutocompleteSessionToken: class {
            constructor() {
              tokens.push(this)
            }
          },
          AutocompleteSuggestion: { fetchAutocompleteSuggestions: fetchSuggestions },
        }
      },
    },
  }
}

const lanang = {
  placePrediction: {
    text: { toString: () => "SM Lanang Premier, Davao City" },
    toPlace: () => ({ id: "place-1", location: { lat: () => 7.1, lng: () => 125.63 }, fetchFields }),
  },
}

const props = () => ({ apiKey: "test-key", onMove: vi.fn(), onPick: vi.fn(), onFail: vi.fn() })

beforeEach(() => {
  listeners = {}
  tokens = []
  panTo = vi.fn()
  fetchFields = vi.fn().mockResolvedValue({})
  fetchSuggestions = vi.fn().mockResolvedValue({ suggestions: [lanang] })
  fakeGoogle()
})

afterEach(() => {
  delete (window as unknown as { google?: object }).google
})

describe("GoogleMap", () => {
  it("reports a move the person made, but not its own pans or a zoom", async () => {
    const p = props()
    const { rerender } = render(<GoogleMap {...p} center={null} />)
    await vi.waitFor(() => expect(listeners.idle).toBeDefined())

    act(() => listeners.idle())
    expect(p.onMove).not.toHaveBeenCalled()

    center = { lat: 7.06, lng: 125.59 }
    act(() => {
      listeners.dragstart()
      listeners.idle()
    })
    expect(p.onMove).toHaveBeenCalledWith({ latitude: 7.06, longitude: 125.59 }, true)

    act(() => listeners.idle())
    expect(p.onMove).toHaveBeenCalledTimes(1)

    rerender(<GoogleMap {...p} center={{ latitude: 7.11, longitude: 125.62 }} />)
    expect(panTo).toHaveBeenCalledWith({ lat: 7.11, lng: 125.62 })
    center = { lat: 7.11, lng: 125.62 }
    act(() => listeners.idle())
    expect(p.onMove).toHaveBeenCalledTimes(1)
  })

  it("moves the pin with a zoom that shifts the centre, without counting it as confirming", async () => {
    const p = props()
    render(<GoogleMap {...p} center={{ latitude: 7.06, longitude: 125.59 }} />)
    await vi.waitFor(() => expect(listeners.idle).toBeDefined())
    act(() => listeners.idle())

    // A wheel zoom at the cursor, or a pinch: no drag, but the centre moves.
    center = { lat: 7.0612, lng: 125.5911 }
    act(() => listeners.idle())

    expect(p.onMove).toHaveBeenCalledTimes(1)
    expect(p.onMove).toHaveBeenCalledWith({ latitude: 7.0612, longitude: 125.5911 }, false)
  })

  it("counts arrow keys on the map as a deliberate move", async () => {
    const p = props()
    const { container } = render(<GoogleMap {...p} center={{ latitude: 7.06, longitude: 125.59 }} />)
    await vi.waitFor(() => expect(listeners.idle).toBeDefined())
    act(() => listeners.idle())

    fireEvent.keyDown(container.querySelector("[aria-describedby='map-help']")!, { key: "ArrowUp" })
    center = { lat: 7.0605, lng: 125.59 }
    act(() => listeners.idle())

    expect(p.onMove).toHaveBeenCalledWith({ latitude: 7.0605, longitude: 125.59 }, true)
  })

  it("searches Davao City with one session token per search, and fetches only the location", async () => {
    const p = props()
    render(<GoogleMap {...p} center={null} />)
    const user = userEvent.setup()

    await user.type(await screen.findByRole("searchbox", { name: "Search a place or street" }), "Lanang")
    await user.click(await screen.findByRole("button", { name: "SM Lanang Premier, Davao City" }))

    const request = fetchSuggestions.mock.lastCall![0]
    expect(request).toMatchObject({
      input: "Lanang",
      region: "ph",
      locationRestriction: { south: 6.960937, west: 125.223472, north: 7.565447, east: 125.681018 },
    })
    expect(fetchSuggestions.mock.calls.every(([r]) => r.sessionToken === tokens[0])).toBe(true)
    expect(fetchFields).toHaveBeenCalledWith({ fields: ["location"] })
    expect(p.onPick).toHaveBeenCalledWith({ latitude: 7.1, longitude: 125.63 }, "place-1")

    await user.clear(screen.getByRole("searchbox", { name: "Search a place or street" }))
    await user.type(screen.getByRole("searchbox", { name: "Search a place or street" }), "Bajada")
    await vi.waitFor(() => expect(fetchSuggestions.mock.lastCall![0].input).toBe("Bajada"))
    expect(fetchSuggestions.mock.lastCall![0].sessionToken).toBe(tokens[1])
  })

  it("picks the first place on Enter, without sending the form around it", async () => {
    const p = props()
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={submit}>
        <GoogleMap {...p} center={null} />
      </form>
    )

    await userEvent.type(await screen.findByRole("searchbox", { name: "Search a place or street" }), "Lanang")
    await screen.findByRole("button", { name: "SM Lanang Premier, Davao City" })
    await userEvent.keyboard("{Enter}")

    await vi.waitFor(() => expect(p.onPick).toHaveBeenCalled())
    expect(submit).not.toHaveBeenCalled()
  })

  it("says when nothing is found", async () => {
    fetchSuggestions.mockResolvedValue({ suggestions: [] })
    render(<GoogleMap {...props()} center={null} />)

    await userEvent.type(await screen.findByRole("searchbox", { name: "Search a place or street" }), "Nowhere")

    expect(await screen.findByText("Nothing found in Davao City. Move the map to your door instead.")).toBeInTheDocument()
  })

  it("says so when a picked place can't be opened", async () => {
    fetchFields.mockRejectedValue(new Error("offline"))
    const p = props()
    render(<GoogleMap {...p} center={null} />)

    await userEvent.type(await screen.findByRole("searchbox", { name: "Search a place or street" }), "Lanang")
    await userEvent.click(await screen.findByRole("button", { name: "SM Lanang Premier, Davao City" }))

    expect(await screen.findByText("We couldn't open that place. Try again, or move the map to your door.")).toBeInTheDocument()
    expect(p.onPick).not.toHaveBeenCalled()
  })

  it("reports a map that didn't load", async () => {
    fakeGoogle(true)
    const p = props()
    render(<GoogleMap {...p} center={null} />)

    await vi.waitFor(() => expect(p.onFail).toHaveBeenCalled())
  })
})
