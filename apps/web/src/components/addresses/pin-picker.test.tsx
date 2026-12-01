import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { emptyPin, PinPicker, type PinState } from "./pin-picker"

vi.mock("@/lib/api", () => ({ api: { POST: vi.fn() } }))
// The Google map needs Google's script, so its own test fakes Google instead.
vi.mock("./google-map", () => ({
  GoogleMap: ({ onMove, onPick }: { onMove: (p: object, deliberate: boolean) => void; onPick: (p: object, id: string) => void }) => (
    <div>
      <button type="button" onClick={() => onMove({ latitude: 7.06, longitude: 125.59 }, true)}>
        Drag the map
      </button>
      <button type="button" onClick={() => onMove({ latitude: 7.06, longitude: 125.59 }, false)}>
        Zoom the map
      </button>
      <button type="button" onClick={() => onPick({ latitude: 7.11, longitude: 125.62 }, "ChIJplace")}>
        Pick a search result
      </button>
    </div>
  ),
}))

// MapLibre needs WebGL, so its own test fakes MapLibre instead.
vi.mock("./maplibre-map", () => ({
  MapLibreMap: ({ onMove, onPick, onFail }: { onMove: (p: object, deliberate: boolean) => void; onPick: (p: object) => void; onFail: () => void }) => (
    <div>
      <button type="button" onClick={() => onMove({ latitude: 7.06, longitude: 125.59 }, false)}>
        Tap the map
      </button>
      <button type="button" onClick={() => onMove({ latitude: 7.08, longitude: 125.72 }, false)}>
        Tap Samal
      </button>
      <button type="button" onClick={() => onMove({ latitude: 7.06, longitude: 125.59 }, true)}>
        Drag the pin
      </button>
      <button type="button" onClick={() => onPick({ latitude: 7.11, longitude: 125.62 })}>
        Pick a place
      </button>
      <button type="button" onClick={onFail}>
        Fail to load
      </button>
    </div>
  ),
}))

const matina = { barangay: "Matina Crossing", barangayPsgcCode: "1130700075", city: "Davao City", plusCode: "6QV73H6R+22" }

function locateAnswers() {
  vi.mocked(api.POST).mockImplementation((async (_path: string, init: { body: { latitude: number } }) =>
    init.body.latitude > 7.075 && init.body.latitude < 7.085
      ? { data: undefined, error: { message: "We deliver in Davao City only for now" }, response: { status: 400 } }
      : { data: matina, response: { status: 200 } }) as never)
}

// The picker is controlled, as the address form holds its state.
function Picker({ initial = emptyPin, onChange, ...props }: { initial?: PinState; onChange?: (s: PinState) => void } & Partial<React.ComponentProps<typeof PinPicker>>) {
  const [value, setValue] = React.useState(initial)
  return (
    <PinPicker
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange?.(next)
      }}
      confirmLabel="This is my door"
      help="Put the pin on your door. The rider follows it."
      mapsKey=""
      {...props}
    />
  )
}

function geolocation(result: { coords: { latitude: number; longitude: number; accuracy: number } } | { code: number }) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (ok: (p: object) => void, fail: (e: object) => void) => ("coords" in result ? ok(result) : fail(result)),
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  locateAnswers()
})

describe("PinPicker without a Google Maps key (MapLibre), in development and production", () => {
  it("shows the MapLibre map and how to place the pin", () => {
    renderWithQuery(<Picker />)

    expect(screen.getByRole("button", { name: "Tap the map" })).toBeInTheDocument()
    expect(screen.queryByText("Development only")).not.toBeInTheDocument()
    expect(screen.getByText("Tap the map, or use your location, to place the pin.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "This is my door" })).toBeDisabled()
  })

  it("shows the barangay from the tapped pin, which only moving the pin changes, then confirms the pin", async () => {
    const onChange = vi.fn()
    renderWithQuery(<Picker onChange={onChange} />)
    const user = userEvent.setup()

    await user.click(screen.getByRole("button", { name: "Tap the map" }))

    expect(api.POST).toHaveBeenCalledWith("/api/me/addresses/locate", { body: { latitude: 7.06, longitude: 125.59 } })
    expect(await screen.findByText("Barangay Matina Crossing, Davao City")).toBeInTheDocument()
    expect(screen.getByText("Wrong barangay? Move the pin.")).toBeInTheDocument()
    expect(screen.queryByRole("textbox", { name: /barangay/i })).not.toBeInTheDocument()
    expect(onChange).toHaveBeenLastCalledWith({ pin: { latitude: 7.06, longitude: 125.59 }, source: "drag", gpsAccuracyM: null, googlePlaceId: null, confirmed: false })

    await user.click(screen.getByRole("button", { name: "This is my door" }))

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ confirmed: true }))
    expect(screen.getByText("Pin confirmed")).toBeInTheDocument()
  })

  it("counts dragging the pin as confirming it", async () => {
    const onChange = vi.fn()
    renderWithQuery(<Picker onChange={onChange} />)

    await userEvent.click(screen.getByRole("button", { name: "Drag the pin" }))

    expect(onChange).toHaveBeenLastCalledWith({ pin: { latitude: 7.06, longitude: 125.59 }, source: "drag", gpsAccuracyM: null, googlePlaceId: null, confirmed: true })
  })

  it("waits for a confirm after a place picked from the search", async () => {
    const onChange = vi.fn()
    renderWithQuery(<Picker onChange={onChange} />)

    await userEvent.click(screen.getByRole("button", { name: "Pick a place" }))

    expect(onChange).toHaveBeenLastCalledWith({ pin: { latitude: 7.11, longitude: 125.62 }, source: "search", gpsAccuracyM: null, googlePlaceId: null, confirmed: false })
    expect(await screen.findByRole("button", { name: "This is my door" })).toBeEnabled()
  })

  it("refuses a pin outside Davao City and keeps the confirm button off", async () => {
    renderWithQuery(<Picker />)

    await userEvent.click(screen.getByRole("button", { name: "Tap Samal" }))

    expect(await screen.findByText("We deliver in Davao City only for now.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "This is my door" })).toBeDisabled()
  })

  it("says the map didn't load when MapLibre fails, and can't confirm", async () => {
    renderWithQuery(<Picker />)

    await userEvent.click(screen.getByRole("button", { name: "Fail to load" }))

    expect(screen.getByText("The map didn't load. Check your connection and try again.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "This is my door" })).toBeDisabled()
  })
})

describe("Use my location", () => {
  it("moves the pin to the phone's location and keeps its accuracy, waiting for a confirm", async () => {
    geolocation({ coords: { latitude: 7.0600001, longitude: 125.5899999, accuracy: 12.2 } })
    const onChange = vi.fn()
    renderWithQuery(<Picker onChange={onChange} />)

    await userEvent.click(screen.getByRole("button", { name: "Use my location" }))

    expect(onChange).toHaveBeenLastCalledWith({
      pin: { latitude: 7.06, longitude: 125.59 },
      source: "gps",
      gpsAccuracyM: 13,
      googlePlaceId: null,
      confirmed: false,
    })
    expect(await screen.findByText("Barangay Matina Crossing, Davao City")).toBeInTheDocument()
  })

  it("warns when the location is rough", async () => {
    geolocation({ coords: { latitude: 7.06, longitude: 125.59, accuracy: 500 } })
    renderWithQuery(<Picker />)

    await userEvent.click(screen.getByRole("button", { name: "Use my location" }))

    expect(await screen.findByText("Your location is only accurate to about 500 m. Move the pin to your door.")).toBeInTheDocument()
  })

  it("says so when the browser refuses", async () => {
    geolocation({ code: 1 })
    renderWithQuery(<Picker />)

    await userEvent.click(screen.getByRole("button", { name: "Use my location" }))

    expect(screen.getByText("We couldn't get your location. Tap the map at your door instead.")).toBeInTheDocument()
  })
})

describe("PinPicker with a Google Maps key", () => {
  it("counts moving the map as confirming the pin", async () => {
    const onChange = vi.fn()
    renderWithQuery(<Picker mapsKey="test-key" onChange={onChange} />)

    await userEvent.click(screen.getByRole("button", { name: "Drag the map" }))

    expect(onChange).toHaveBeenLastCalledWith({ pin: { latitude: 7.06, longitude: 125.59 }, source: "drag", gpsAccuracyM: null, googlePlaceId: null, confirmed: true })
    expect(screen.queryByRole("button", { name: "Tap the map" })).not.toBeInTheDocument()
  })

  it("moves the pin with a zoom but waits for a confirm", async () => {
    const onChange = vi.fn()
    renderWithQuery(<Picker mapsKey="test-key" onChange={onChange} />)

    await userEvent.click(screen.getByRole("button", { name: "Zoom the map" }))

    expect(onChange).toHaveBeenLastCalledWith({ pin: { latitude: 7.06, longitude: 125.59 }, source: "drag", gpsAccuracyM: null, googlePlaceId: null, confirmed: false })
  })

  it("waits for a confirm after a search result", async () => {
    const onChange = vi.fn()
    renderWithQuery(<Picker mapsKey="test-key" onChange={onChange} />)

    await userEvent.click(screen.getByRole("button", { name: "Pick a search result" }))

    expect(onChange).toHaveBeenLastCalledWith({ pin: { latitude: 7.11, longitude: 125.62 }, source: "search", gpsAccuracyM: null, googlePlaceId: "ChIJplace", confirmed: false })
    expect(await screen.findByRole("button", { name: "This is my door" })).toBeEnabled()
  })
})
