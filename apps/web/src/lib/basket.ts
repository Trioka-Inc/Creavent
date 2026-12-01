"use client"

import { MAX_ORDER_QUANTITY } from "@creavent/shared"
import * as React from "react"

// The basket (docs/event-shop/02-flows-and-pages.md P5, §1.1): one booth at a
// time, in this browser until the order is placed. From Review order on it
// travels in the checkout's address (?items=), so log in, signup and an email
// link opened in another browser keep it. The name and price here are only for
// the basket bar; the quote and placing the order use the database's.
export type BasketItem = { productId: string; name: string; price: number; quantity: number }
export type Basket = { eventSlug: string; vendorSlug: string; vendorProfileId: string; shopName: string; items: BasketItem[] }
type Booth = Omit<Basket, "items">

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

export function readBasket(): Basket | null {
  const raw = storage()?.getItem(KEY) ?? null
  if (raw === cached.raw) return cached.basket
  let basket: Basket | null = null
  try {
    basket = raw ? (JSON.parse(raw) as Basket) : null
  } catch {
    basket = null
  }
  cached = { raw, basket }
  return basket
}

function write(basket: Basket | null) {
  const s = storage()
  if (!s) return
  if (basket && basket.items.length) s.setItem(KEY, JSON.stringify(basket))
  else s.removeItem(KEY)
  listeners.forEach((l) => l())
}

// "other_booth": the basket holds another booth's items, so the caller asks
// "Start a new basket?" and calls again with replace (02 P5).
export function addToBasket(booth: Booth, item: Omit<BasketItem, "quantity">, quantity: number, options: { replace?: boolean } = {}): "added" | "other_booth" {
  const current = readBasket()
  const same = current && current.eventSlug === booth.eventSlug && current.vendorSlug === booth.vendorSlug
  if (current && !same && !options.replace) return "other_booth"
  const items = same ? [...current.items] : []
  const at = items.findIndex((i) => i.productId === item.productId)
  if (at >= 0) items[at] = { ...items[at]!, ...item, quantity: Math.min(MAX_ORDER_QUANTITY, items[at]!.quantity + quantity) }
  else items.push({ ...item, quantity: Math.min(MAX_ORDER_QUANTITY, quantity) })
  write({ ...booth, items })
  return "added"
}

export function setQuantity(productId: string, quantity: number) {
  const current = readBasket()
  if (!current) return
  const items = current.items.flatMap((i) => (i.productId !== productId ? [i] : quantity > 0 ? [{ ...i, quantity: Math.min(MAX_ORDER_QUANTITY, quantity) }] : []))
  write({ ...current, items })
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

export function basketQuery(basket: { items: { productId: string; quantity: number }[] }) {
  return `items=${basket.items.map((i) => `${i.productId}.${i.quantity}`).join(",")}`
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
