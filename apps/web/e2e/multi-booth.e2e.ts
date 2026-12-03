import { expect, test, type Browser, type Page } from "@playwright/test"
import pg from "pg"

import { FakeMaya } from "./fake-maya"
import { cancelOpenOrders } from "./open-orders"

// The multi-booth basket's main path (docs/event-shop/05-multi-booth-basket.md §11), on phones, with a fake
// Maya: a consumer fills one basket from two booths and places it with one delivery fee; payment opens once
// both vendors accept; after payment one vendor can't hand over, so their goods are owed back while the
// delivery carries on for the other booth; staff record the refund and the consumer sees it.
//
// Runs like delivery.e2e.ts: the built API started with MAYA_API_BASE=http://127.0.0.1:4015 (or the port in
// FAKE_MAYA_PORT), ORDER_CUTOFF_MINUTES=0 and DELIVERY_PROVIDER=staff_maxim (so the delivery waits for staff
// and no rider picks up first), the worker, the web app, and `pnpm db:seed`. It opens the live market's hours
// to the whole day, and cancels consumer@'s open orders at Lola's Ukay first, so it can run again. Uses
// consumer@, vendor@ (Lola's Ukay), vendor7@ (Kalye Kicks) and admin@: four sign-ins, and the API allows 5 in
// 5 minutes from one address.

test.use({ viewport: { width: 375, height: 812 } })
test.setTimeout(300_000)

const FAKE_PORT = Number(process.env.FAKE_MAYA_PORT ?? 4015)
const market = "/events/kalachuchi-weekday-market/shop"
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
const maya = new FakeMaya()

test.beforeAll(async () => {
  await db.connect()
  await cancelOpenOrders(db)
  // All day, every day this week, in Manila.
  await db.query(
    `UPDATE events SET starts_at = date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila' - interval '1 day',
       ends_at = date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila' + interval '5 days 23 hours 59 minutes'
     WHERE slug = 'kalachuchi-weekday-market'`
  )
  await maya.start(FAKE_PORT)
})

test.afterAll(async () => {
  await maya.stop()
  await db.end()
})

async function signIn(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage()
  // The dev server's "Cache disabled" badge sits over the 375 px sheet's Add to basket.
  await page.addInitScript(() => {
    const hide = () => {
      const style = document.createElement("style")
      style.textContent = "nextjs-portal{display:none!important}"
      document.head?.append(style)
    }
    if (document.head) hide()
    else document.addEventListener("DOMContentLoaded", hide)
  })
  await page.goto("/login")
  await expect(async () => {
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_PASSWORD!)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  return page
}

// Each person has their own phone: a page covered by another window is hidden to Chrome, which pauses its
// polling, as a locked phone would. So each page comes to the front before it is used.
async function front(page: Page) {
  await page.bringToFront()
  return page
}

async function vendorAtOrders(browser: Browser, email: string) {
  const page = await signIn(browser, email)
  await page.goto("/vendor/orders")
  await page.getByRole("button", { name: "Turn on sound" }).click()
  await page.getByRole("button", { name: "Yes", exact: true }).click()
  return page
}

async function accept(vendor: Page) {
  await front(vendor)
  await vendor.getByRole("alertdialog", { name: "New order" }).getByRole("button", { name: "Accept" }).click({ timeout: 30_000 })
  // The accept is sent when the 10-second Undo ends, and the confirmation closes.
  await expect(vendor.getByRole("alertdialog")).toBeHidden({ timeout: 20_000 })
}

async function addFromBooth(page: Page, slug: string, product: string) {
  await page.goto(`${market}/${slug}`)
  await page.getByRole("button", { name: new RegExp(product) }).first().click()
  await page.getByRole("dialog", { name: product }).getByRole("button", { name: "Add to basket" }).click()
}

const narrow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

test("one basket across two booths: one payment, one delivery, and a refund for the booth that can't hand over", async ({ browser }) => {
  const lola = await vendorAtOrders(browser, "vendor@creavent.test")
  const kalye = await vendorAtOrders(browser, "vendor7@creavent.test")
  const consumer = await signIn(browser, "consumer@creavent.test")
  await FakeMaya.hostedPage(consumer)

  // 1. One basket from two booths, with no dialog in between, and one delivery fee.
  await front(consumer)
  await addFromBooth(consumer, "lolas-ukay", "Denim jacket")
  await addFromBooth(consumer, "kalye-kicks", "Retro runners, size 8")
  await expect(consumer.getByText(/^2 items from 2 booths · ₱2,250 \+ ₱[\d,]+ delivery · [\d.]+ km$/)).toBeVisible()
  await consumer.getByRole("link", { name: "Review order" }).click()
  await expect(consumer.getByRole("region", { name: "Lola's Ukay" }).getByText("Subtotal ₱450")).toBeVisible()
  await expect(consumer.getByRole("region", { name: "Kalye Kicks" }).getByText("Subtotal ₱1,800")).toBeVisible()
  await expect(consumer.getByText(/^Delivery ₱\d+ · [\d.]+ km$/)).toHaveCount(1)
  await narrow(consumer)
  await consumer.getByRole("button", { name: /^Place order · ₱/ }).click()
  await consumer.waitForURL(/\/orders\/[0-9a-f-]{36}$/)
  const orderUrl = consumer.url()
  const marketOrderId = orderUrl.split("/").pop()!
  await expect(consumer.getByRole("heading", { name: "Waiting for 2 booths" })).toBeVisible()
  const number = (await consumer.getByText(/^MKT-\d{4}$/).first().textContent())!

  // 2. The first accept waits for the other booth; the second opens one payment.
  await accept(lola)
  await expect(lola.getByText(/^Accepted\. The buyer ordered from 2 booths\./).first()).toBeVisible({ timeout: 20_000 })
  await accept(kalye)
  await front(consumer)
  await expect(consumer.getByRole("heading", { name: "All 2 booths accepted" })).toBeVisible({ timeout: 20_000 })
  await consumer.getByRole("button", { name: /^Pay ₱/ }).click()
  await consumer.waitForURL(/payments-web-sandbox\.maya\.ph\/v2\/checkout\?id=/)
  expect(maya.checkouts).toHaveLength(1)
  const checkout = maya.last()
  checkout.status = "PAYMENT_SUCCESS"
  await consumer.goto(checkout.redirectUrl.success)
  await expect(consumer.getByRole("heading", { name: "Paid. We're booking a rider." })).toBeVisible({ timeout: 30_000 })

  // 3. Kalye Kicks can't hand over: their goods are owed back, and the rest still goes out.
  const booth = await db.query<{ id: string }>(
    `SELECT o.id FROM orders o JOIN vendor_profiles vp ON vp.id = o.vendor_profile_id WHERE o.market_order_id = $1 AND vp.slug = 'kalye-kicks'`,
    [marketOrderId]
  )
  await front(kalye)
  await kalye.goto(`/vendor/orders/${booth.rows[0]!.id}`)
  await expect(kalye.getByText("One rider collects from 2 booths.")).toBeVisible({ timeout: 20_000 })
  await kalye.getByRole("button", { name: "Can't hand it over" }).click()
  const why = kalye.getByRole("dialog", { name: /^Can't hand over ORD-\d{4}\?$/ })
  await why.getByRole("radio", { name: "Out of stock" }).check()
  await why.getByRole("button", { name: "Can't hand it over" }).click()
  await expect(why).toBeHidden()
  await front(consumer)
  await consumer.goto(orderUrl)
  await expect(consumer.getByText("Kalye Kicks couldn't hand over your items. ₱1,800 will be refunded.")).toBeVisible({ timeout: 20_000 })
  await expect(consumer.getByText("₱1,800 due")).toBeVisible()
  await narrow(consumer)

  // 4. Staff: the delivery carries on for Lola's Ukay, and the refund is recorded.
  const staff = await signIn(browser, "admin@creavent.test")
  await staff.goto("/admin/deliveries")
  await staff.getByRole("article", { name: number }).getByRole("link", { name: number }).click()
  const stops = staff.getByRole("region", { name: "Booths to collect from" })
  await expect(stops.getByRole("listitem").filter({ hasText: "Kalye Kicks" }).getByText("Failed")).toBeVisible()
  await expect(stops.getByRole("button", { name: "Close Lola's Ukay as failed" })).toBeVisible()
  await narrow(staff)
  await staff.goto("/admin/refunds")
  const refund = staff.getByRole("article", { name: `${number} · ₱1,800` })
  await refund.getByRole("button", { name: "Record refund" }).click()
  const record = staff.getByRole("dialog", { name: `Record the ₱1,800 refund for ${number}?` })
  await record.getByLabel("How it was refunded").fill("End-to-end test, no money moved")
  await record.getByRole("button", { name: "Record refund" }).click()
  await expect(record).toBeHidden()
  await expect(refund).toBeHidden()
  await narrow(staff)
  await front(consumer)
  await consumer.goto(orderUrl)
  await expect(consumer.getByText("Kalye Kicks couldn't hand over your items. ₱1,800 was refunded (test).")).toBeVisible({ timeout: 20_000 })

  const { rows } = await db.query(
    `SELECT m.status, (SELECT count(*)::int FROM deliveries d WHERE d.market_order_id = m.id) AS deliveries,
       (SELECT count(*)::int FROM order_payments p WHERE p.market_order_id = m.id) AS payments,
       (SELECT string_agg(r.kind || ' ' || r.amount || ' ' || r.status, ', ') FROM order_refunds r JOIN order_payments p ON p.id = r.order_payment_id WHERE p.market_order_id = m.id) AS refunds
     FROM market_orders m WHERE m.id = $1`,
    [marketOrderId]
  )
  expect(rows).toEqual([{ status: "paid", deliveries: 1, payments: 1, refunds: "booth_failed 1800.00 refunded" }])
})
