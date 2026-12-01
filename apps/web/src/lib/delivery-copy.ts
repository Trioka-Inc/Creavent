import { barangayLabel, type DeliveryDropoff, type DeliveryPickup } from "@creavent/shared"

// What staff paste into the Maxim app (docs/event-shop/03-payments-and-delivery.md §4.2). The order of
// Maxim's booking form isn't known yet: the first test booking settles it (04 §5 Q27).

// Phone numbers copy as digits only ("09000000001"), and read with spaces ("+63 900 000 0001").
export const digitsPhone = (phone: string) => phone.replace(/^\+63/, "0")
export const spacedPhone = (phone: string) => phone.replace(/^\+63(\d{3})(\d{3})(\d{4})$/, "+63 $1 $2 $3")
// Pins copy as "latitude, longitude", 6 decimals.
export const pinText = (latitude: number, longitude: number) => `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`

const join = (parts: (string | null | undefined)[], sep = ", ") => parts.filter(Boolean).join(sep)
const place = (barangay: string | null | undefined, city: string | null | undefined) => join([barangay && barangayLabel(barangay), city])
const pinLine = (lat: number | null | undefined, lng: number | null | undefined, plusCode: string | null | undefined) =>
  lat != null && lng != null ? join([`Pin ${pinText(lat, lng)}`, plusCode && `Plus Code ${plusCode}`], " · ") : null

export function pickupLines(p: DeliveryPickup) {
  return [
    p.vendorName ? `${join([p.vendorName, p.vendorPhone && spacedPhone(p.vendorPhone)])} (${p.shopName})` : join([p.shopName, p.vendorPhone && spacedPhone(p.vendorPhone)]),
    p.landmark && `Landmark: ${p.landmark}`,
    join([p.venueName, p.addressLine]),
    place(p.barangay, p.city),
    p.slotLabel && `Booth ${p.slotLabel}.${p.entryNotes ? ` ${p.entryNotes.replace(/\.?$/, ".")}` : ""}`,
    pinLine(p.latitude, p.longitude, p.plusCode),
    p.mapsUrl,
  ].filter((l): l is string => Boolean(l))
}

export function dropoffLines(d: DeliveryDropoff) {
  return [
    join([d.recipientName, d.phone && spacedPhone(d.phone)]),
    d.landmark && `Landmark: ${d.landmark}`,
    join([d.addressLine, place(d.barangay, d.city)]),
    pinLine(d.latitude, d.longitude, d.plusCode),
    d.mapsUrl,
    d.notes && `Note: ${d.notes}`,
  ].filter((l): l is string => Boolean(l))
}

// The note is cut to 1,000 characters (Grab's limit; Maxim's isn't known), dropping the links first (03 §4.2).
const MAX_NOTE = 1000

export function driverNote(order: { number: string; items: { name: string; quantity: number }[] }, p: DeliveryPickup, d: DeliveryDropoff) {
  const lines = [
    ...pickupLines(p).map((l, i) => (i === 0 ? `PICKUP: ${l}` : l)),
    ...dropoffLines(d).map((l, i) => (i === 0 ? `DROP-OFF: ${l}` : l)),
    `Order ${order.number}: ${order.items.map((i) => `${i.quantity} x ${i.name}`).join(", ")}. Non-food. Handle with care.`,
  ]
  const full = lines.join("\n")
  if (full.length <= MAX_NOTE) return full
  const short = lines.filter((l) => !l.startsWith("https://")).join("\n")
  return short.length <= MAX_NOTE ? short : `${short.slice(0, MAX_NOTE - 1)}…`
}
