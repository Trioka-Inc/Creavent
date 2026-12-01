import type { AdminDelivery } from "@creavent/shared"
import { describe, expect, it } from "vitest"

import { digitsPhone, driverNote, dropoffLines, pickupLines, pinText, spacedPhone } from "./delivery-copy"

const pickup: NonNullable<AdminDelivery["pickup"]> = {
  shopName: "Sample Crafts",
  vendorName: "Ana Example",
  vendorPhone: "+639000000001",
  slotLabel: "A3 (Section B)",
  eventName: "Sample Weekend Market",
  venueName: "Sample Weekend Market",
  addressLine: "12 Example St",
  barangay: "Sample",
  city: "Davao City",
  landmark: "Beside the covered court's main gate",
  plusCode: "6QV74JCF+22",
  latitude: 7.07,
  longitude: 125.61,
  mapsUrl: "https://www.google.com/maps/search/?api=1&query=7.070000%2C125.610000",
  entryNotes: "Riders enter at Gate 2",
}
const dropoff: NonNullable<AdminDelivery["dropoff"]> = {
  recipientName: "Ben Example",
  phone: "+639000000002",
  addressLine: "4 Purok Road",
  landmark: "beside the green gate, near Purok 5 chapel",
  barangay: "Matina Crossing",
  city: "Davao City",
  latitude: 7.06,
  longitude: 125.59,
  plusCode: "6QV73H6R+22",
  mapsUrl: "https://www.google.com/maps/search/?api=1&query=7.06%2C125.59",
  notes: "Call when you're at the gate",
}
const order = { number: "ORD-0001", items: [{ name: "Canvas tote bag", quantity: 2 }, { name: "Keychain", quantity: 1 }] }

// The staff handoff to Maxim (docs/event-shop/03-payments-and-delivery.md §4.2).
describe("delivery copy formats", () => {
  it("copies phone numbers as digits only and shows them with spaces", () => {
    expect(digitsPhone("+639000000001")).toBe("09000000001")
    expect(spacedPhone("+639000000001")).toBe("+63 900 000 0001")
  })

  it("copies a pin as latitude, longitude with 6 decimals", () => {
    expect(pinText(7.07, 125.61)).toBe("7.070000, 125.610000")
  })

  it("lays out the pickup leg: contact, landmark, venue, barangay and city, booth and entry, pin and Plus Code, map link", () => {
    expect(pickupLines(pickup)).toEqual([
      "Ana Example, +63 900 000 0001 (Sample Crafts)",
      "Landmark: Beside the covered court's main gate",
      "Sample Weekend Market, 12 Example St",
      "Barangay Sample, Davao City",
      "Booth A3 (Section B). Riders enter at Gate 2.",
      "Pin 7.070000, 125.610000 · Plus Code 6QV74JCF+22",
      pickup.mapsUrl,
    ])
  })

  it("leaves out what a venue doesn't have, such as a landmark or entry notes", () => {
    const lines = pickupLines({ ...pickup, landmark: null, entryNotes: null, plusCode: null, vendorPhone: null })
    expect(lines).toEqual([
      "Ana Example (Sample Crafts)",
      "Sample Weekend Market, 12 Example St",
      "Barangay Sample, Davao City",
      "Booth A3 (Section B).",
      "Pin 7.070000, 125.610000",
      pickup.mapsUrl,
    ])
  })

  it("names the shop once when the vendor's name and phone are gone (after retention)", () => {
    expect(pickupLines({ ...pickup, vendorName: null, vendorPhone: null })[0]).toBe("Sample Crafts")
  })

  it("lays out the drop-off leg with the notes for the rider", () => {
    expect(dropoffLines(dropoff)).toEqual([
      "Ben Example, +63 900 000 0002",
      "Landmark: beside the green gate, near Purok 5 chapel",
      "4 Purok Road, Barangay Matina Crossing, Davao City",
      "Pin 7.060000, 125.590000 · Plus Code 6QV73H6R+22",
      dropoff.mapsUrl,
      "Note: Call when you're at the gate",
    ])
  })

  it("writes one driver note for Maxim's comment field: both legs and the items", () => {
    expect(driverNote(order, pickup, dropoff)).toBe(
      [
        "PICKUP: Ana Example, +63 900 000 0001 (Sample Crafts)",
        "Landmark: Beside the covered court's main gate",
        "Sample Weekend Market, 12 Example St",
        "Barangay Sample, Davao City",
        "Booth A3 (Section B). Riders enter at Gate 2.",
        "Pin 7.070000, 125.610000 · Plus Code 6QV74JCF+22",
        pickup.mapsUrl,
        "DROP-OFF: Ben Example, +63 900 000 0002",
        "Landmark: beside the green gate, near Purok 5 chapel",
        "4 Purok Road, Barangay Matina Crossing, Davao City",
        "Pin 7.060000, 125.590000 · Plus Code 6QV73H6R+22",
        dropoff.mapsUrl,
        "Note: Call when you're at the gate",
        "Order ORD-0001: 2 x Canvas tote bag, 1 x Keychain. Non-food. Handle with care.",
      ].join("\n")
    )
  })

  it("keeps the note to 1,000 characters, dropping the map links first", () => {
    const many = { number: "ORD-0001", items: Array.from({ length: 20 }, (_, i) => ({ name: `Hand-woven abaca table runner number ${i}`, quantity: 3 })) }
    const note = driverNote(many, pickup, dropoff)
    expect(note.length).toBeLessThanOrEqual(1000)
    expect(note).not.toContain("https://")
    expect(note.startsWith("PICKUP: Ana Example")).toBe(true)
    expect(note.endsWith("…")).toBe(true)
  })

  it("drops only the links when that is enough", () => {
    const some = { number: "ORD-0001", items: Array.from({ length: 13 }, (_, i) => ({ name: `Hand-woven abaca runner ${i}`, quantity: 1 })) }
    const note = driverNote(some, pickup, dropoff)
    expect(note.length).toBeLessThanOrEqual(1000)
    expect(note).not.toContain("https://")
    expect(note.endsWith("Non-food. Handle with care.")).toBe(true)
  })
})
