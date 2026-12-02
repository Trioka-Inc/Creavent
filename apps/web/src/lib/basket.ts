"use client"

import { MAX_ORDER_QUANTITY } from "@creavent/shared"
import * as React from "react"

// The basket (docs/event-shop/02-flows-and-pages.md P5, §1.1; 05 §7.1): one
// market at a time, with items from any of its booths, in this browser until
// the order is placed. From Review order on it travels in the checkout's
// address (?items=), so log in, signup and an email link opened in another
// browser keep it. The names and prices here are only for the basket bar; the
// quote and placing the order use the database's.
export type BasketItem = { productId: string; name: string; price: number; quantity: number }
export type BasketBooth = { vendorSlug: string; vendorProfileId: string; shopName: string; items: BasketItem[] }
export type Basket = { eventSlug: string; eventName: string | null; booths: BasketBooth[] }
export type BasketMarket = { eventSlug: string; eventName: string | null }
type Booth = Omit<BasketBooth, "items">
type Line = { productId: string; quantity: number }

const KEY = "creavent-basket"
const listeners = new Set<() => void>()
let cached: { raw: string | null; basket: Basket | null } = { raw: null, basket: null }

function storage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

// A basket saved before baskets held several booths was one booth's.
function parse(raw: string): Basket | null {
  const saved = JSON.parse(raw) as Basket | (Booth & { eventSlug: string; items: BasketItem[] })
  if ("booths" in saved) return saved
  const { eventSlug, items, ...booth } = saved
  return { eventSlug, eventName: null, booths: [{ ...booth, items }] }
}

export function readBasket(): Basket | null {
  const raw = storage()?.getItem(KEY) ?? null
  if (raw === cached.raw) return cached.basket
  let basket: Basket | null = null
  try {
    basket = raw ? parse(raw) : null
  } catch {
    basket = null
  }
  cached = { raw, basket }
  return basket
}

// A booth with no items left leaves the basket, and an empty basket is cleared.
function write(basket: Basket | null) {
  const s = storage()
  if (!s) return
  const booths = basket?.booths.filter((b) => b.items.length) ?? []
  if (basket && booths.length) s.setItem(KEY, JSON.stringify({ ...basket, booths }))
  else s.removeItem(KEY)
  listeners.forEach((l) => l())
}

// "other_market": the basket holds another market's items, so the caller asks
// "Start a new basket?" and calls again with replace (02 P5).
export function addToBasket(market: BasketMarket, booth: Booth, item: Omit<BasketItem, "quantity">, quantity: number, options: { replace?: boolean } = {}): "added" | "other_market" {
  const current = readBasket()
  const same = current?.eventSlug === market.eventSlug
  if (current && !same && !options.replace) return "other_market"
  const booths = same ? current.booths.map((b) => ({ ...b, items: [...b.items] })) : []
  let entry = booths.find((b) => b.vendorProfileId === booth.vendorProfileId)
  if (!entry) booths.push((entry = { ...booth, items: [] }))
  const at = entry.items.findIndex((i) => i.productId === item.productId)
  if (at >= 0) entry.items[at] = { ...entry.items[at]!, ...item, quantity: Math.min(MAX_ORDER_QUANTITY, entry.items[at]!.quantity + quantity) }
  else entry.items.push({ ...item, quantity: Math.min(MAX_ORDER_QUANTITY, quantity) })
  write({ eventSlug: market.eventSlug, eventName: market.eventName ?? current?.eventName ?? null, booths })
  return "added"
}

export function setQuantity(productId: string, quantity: number) {
  const current = readBasket()
  if (!current) return
  const booths = current.booths.map((b) => ({
    ...b,
    items: b.items.flatMap((i) => (i.productId !== productId ? [i] : quantity > 0 ? [{ ...i, quantity: Math.min(MAX_ORDER_QUANTITY, quantity) }] : [])),
  }))
  write({ ...current, booths })
}

export function removeBooth(vendorProfileId: string) {
  const current = readBasket()
  if (!current) return
  write({ ...current, booths: current.booths.filter((b) => b.vendorProfileId !== vendorProfileId) })
}

export function clearBasket() {
  write(null)
}

export function useBasket() {
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l)
      const other = (e: StorageEvent) => e.key === KEY && l()
      window.addEventListener("storage", other)
      return () => {
        listeners.delete(l)
        window.removeEventListener("storage", other)
      }
    },
    readBasket,
    () => null
  )
}

// Every booth's lines, in one list: what the quote, the checkout's address and Place order take.
export function basketLines(basket: Basket): Line[] {
  return basket.booths.flatMap((b) => b.items.map((i) => ({ productId: i.productId, quantity: i.quantity })))
}

export function basketQuery(lines: Line[]) {
  return `items=${lines.map((i) => `${i.productId}.${i.quantity}`).join(",")}`
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The checkout's ?items=, untrusted like any request: the quote checks every item.
export function parseBasketQuery(value: string | null) {
  return (value ?? "").split(",").flatMap((part) => {
    const [productId, q] = part.split(".")
    const quantity = Number(q)
    return productId && UUID.test(productId) && Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_ORDER_QUANTITY ? [{ productId, quantity }] : []
  })
}
