import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test"
import pg from "pg"

import { FakeMaya } from "./fake-maya"

// B8's milestone (docs/prototype/03-payments-and-delivery.md §3.8), on phones, with a fake Maya and the test courier:
// 1. A paid order books itself, and the shopper's page goes through booking, the rider, on the way and delivered,
//    with nobody at Creavent touching it. The vendor sees the rider coming.
// 2. The fallback: "no rider" in the address's notes for the rider makes the test courier find no rider. The delivery
//    waits in Needs staff with the courier's reason; staff book it by hand instead, and the console's steps finish it.
//
// Needs the built API started with MAYA_API_BASE=http://127.0.0.1:4015 (this test's fake Maya, or the port in
// FAKE_MAYA_PORT), ORDER_CUTOFF_MINUTES=0, the jobs running (RUN_WORKER_IN_API=true, or the worker), DELIVERY_PROVIDER
// unset (or test_courier) and TEST_COURIER_STEP_SECONDS=90; the web app; and `pnpm db:seed`. The refresh job runs once
// a minute, so a step shorter than about 70 seconds can land two steps in one run and skip a state on the page; 90
// keeps every state visible for at least one run. It takes about 8 minutes. It opens the live market's hours to the
// whole day, and cancels consumer@'s open orders at Lola's Ukay first, so it can run again. It signs in three times:
// wait 5 minutes between runs, or restart the API.

test.use({ viewport: { width: 375, height: 812 } })
test.setTimeout(15 * 60_000)

const FAKE_PORT = Number(process.env.FAKE_MAYA_PORT ?? 4015)
const STEP = 3 * 60_000
const booth = "/events/kalachuchi-weekday-market/shop/lolas-ukay"
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
const maya = new FakeMaya()
const homeNotes = `SELECT id, notes FROM delivery_addresses WHERE is_default AND deleted_at IS NULL AND user_id = (SELECT id FROM users WHERE email = 'consumer@creavent.test')`
let home: { id: string; notes: string | null }

test.beforeAll(async () => {
  await db.connect()
  await db.query(
    `UPDATE orders SET status = 'canceled', canceled_by = 'consumer', canceled_at = now()
     WHERE status IN ('placed', 'accepted') AND consumer_user_id = (SELECT id FROM users WHERE email = 'consumer@creavent.test')
       AND vendor_profile_id = (SELECT id FROM vendor_profiles WHERE slug = 'lolas-ukay')`
  )
  await db.query(`UPDATE order_payments SET status = 'expired', expired_at = now(), provider_status = 'PAYMENT_CANCELLED' WHERE status IN ('pending', 'failed') AND order_id IN (SELECT id FROM orders WHERE status = 'canceled')`)
  // All day, every day this week, in Manila.
  await db.query(
    `UPDATE events SET starts_at = date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila' - interval '1 day',
       ends_at = date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila' + interval '5 days 23 hours 59 minutes'
     WHERE slug = 'kalachuchi-weekday-market'`
  )
  home = (await db.query(homeNotes)).rows[0]
  await maya.start(FAKE_PORT)
})

test.afterAll(async () => {
  if (home) await db.query(`UPDATE delivery_addresses SET notes = $2 WHERE id = $1`, [home.id, home.notes])
  await maya.stop()
  await db.end()
})

async function signIn(browser: Browser, email: string, options: BrowserContextOptions = {}) {
  const page = await (await browser.newContext(options)).newPage()
  // The dev server's "Cache disabled" badge sits over the 375 px sheet's Add to basket.
  await page.addInitScript(() => {
    const hide = () => document.head?.insertAdjacentHTML("beforeend", "<style>nextjs-portal{display:none!important}</style>")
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

// Each person has their own phone: a page covered by another window is hidden to Chrome, which pauses its polling,
// as a locked phone would. So each page comes to the front before it is used.
async function front(page: Page) {
  await page.bringToFront()
  return page
}

// Order the Denim jacket at Lola's Ukay, the vendor accepts, and the fake Maya says paid. Returns the order's page.
async function orderAndPay(consumer: Page, vendor: Page) {
  await front(consumer)
  await consumer.goto(booth)
  await consumer.getByRole("button", { name: /Denim jacket/ }).first().click()
  await consumer.getByRole("dialog", { name: "Denim jacket" }).getByRole("button", { name: "Add to basket" }).click()
  await consumer.getByRole("link", { name: "Review order" }).click()
  await consumer.getByRole("button", { name: /^Place order · ₱/ }).click()
  await consumer.waitForURL(/\/orders\/[0-9a-f-]{36}$/)
  const orderUrl = consumer.url()
  const number = (await consumer.getByText(/^ORD-\d{4}$/).first().textContent())!
  await front(vendor)
  await vendor.getByRole("alertdialog", { name: "New order" }).getByRole("button", { name: "Accept" }).click({ timeout: 30_000 })
  await expect(vendor.getByRole("alertdialog")).toBeHidden({ timeout: 20_000 })
  await front(consumer)
  await consumer.getByRole("button", { name: /^Pay ₱/ }).click({ timeout: 20_000 })
  await consumer.waitForURL(/payments-web-sandbox\.maya\.ph\/v2\/checkout\?id=/)
  const checkout = maya.last()
  checkout.status = "PAYMENT_SUCCESS"
  await consumer.goto(checkout.redirectUrl.success)
  await expect(consumer.getByRole("heading", { name: "Paid. We're booking a rider." })).toBeVisible({ timeout: 30_000 })
  return { orderUrl, orderId: orderUrl.split("/").pop()!, number }
}

test("a paid order books itself with the test courier; when it finds no rider, staff book it by hand", async ({ browser }) => {
  const vendor = await signIn(browser, "vendor@creavent.test")
  await vendor.goto("/vendor/orders")
  await vendor.getByRole("button", { name: "Turn on sound" }).click()
  await vendor.getByRole("button", { name: "Yes", exact: true }).click()
  const consumer = await signIn(browser, "consumer@creavent.test")
  await FakeMaya.hostedPage(consumer)
  const staff = await signIn(browser, "admin@creavent.test")

  // 1. Nobody touches it: booked at once, then a step every 90 seconds.
  await db.query(`UPDATE delivery_addresses SET notes = NULL WHERE id = $1`, [home.id])
  const auto = await orderAndPay(consumer, vendor)
  await expect(consumer.getByRole("heading", { name: "Your rider: Test Rider · TEST 001" })).toBeVisible({ timeout: STEP })
  await expect(consumer.getByRole("link", { name: "Call rider" })).toHaveAttribute("href", "tel:+639000000009")
  await front(vendor)
  await vendor.goto(`/vendor/orders/${auto.orderId}`)
  await expect(vendor.getByText("Rider coming: Test Rider · TEST 001. Hand the order to this rider.")).toBeVisible({ timeout: 20_000 })
  await front(consumer)
  await expect(consumer.getByRole("heading", { name: "On the way to you" })).toBeVisible({ timeout: STEP })
  await expect(consumer.getByRole("heading", { name: /^Delivered at \d{1,2}(:\d{2})? [AP]M$/ })).toBeVisible({ timeout: STEP })
  await expect(consumer.locator("main")).not.toContainText(/staff|Maxim|test courier/i)
  const automatic = await db.query(
    `SELECT o.status, d.provider, d.status AS delivery, d.external_ref, d.fare_amount IS NOT NULL AS fare,
       (SELECT count(*)::int FROM delivery_events e WHERE e.delivery_id = d.id AND e.actor_user_id IS NOT NULL) AS by_staff,
       (SELECT count(*)::int FROM delivery_events e WHERE e.delivery_id = d.id AND e.to_status = 'needs_staff') AS to_staff
     FROM orders o JOIN deliveries d ON d.order_id = o.id WHERE o.id = $1`,
    [auto.orderId]
  )
  expect(automatic.rows).toEqual([{ status: "completed", provider: "test_courier", delivery: "delivered", external_ref: expect.stringMatching(/^TEST-ORD-\d{4}-[0-9A-Z]+$/), fare: true, by_staff: 0, to_staff: 0 }])

  // 2. The fallback: the address says "no rider", so the courier finds none and staff take it.
  await db.query(`UPDATE delivery_addresses SET notes = 'Test: no rider' WHERE id = $1`, [home.id])
  const fallback = await orderAndPay(consumer, vendor)
  await db.query(`UPDATE delivery_addresses SET notes = $2 WHERE id = $1`, [home.id, home.notes])
  await front(staff)
  await staff.goto("/admin/deliveries")
  const card = staff.getByRole("article", { name: fallback.number })
  await expect(card).toBeVisible({ timeout: 30_000 })
  await expect(card.getByText("The test courier found no rider.")).toBeVisible()
  await expect(card.getByText("Test courier", { exact: true })).toBeVisible()
  await card.getByRole("link", { name: fallback.number }).click()
  await staff.waitForURL(/\/admin\/deliveries\/[0-9a-f-]{36}$/)
  const courierPage = staff.url()
  await staff.getByRole("button", { name: "Book it by hand instead" }).click()
  // The new Maxim delivery has its own page. The console list stays mounted, hidden, so look in this page's header.
  await staff.waitForURL((url) => url.href !== courierPage, { timeout: 20_000 })
  await expect(staff.getByRole("region", { name: "4 Driver note" })).toBeVisible({ timeout: 20_000 })
  await expect(staff.getByRole("heading", { level: 1, name: fallback.number }).locator("..").getByText("Maxim, by staff")).toBeVisible()
  await staff.getByLabel("Maxim booking reference").fill(`MX-E2E-${Date.now()}`)
  await staff.getByLabel("Fare").fill("82.50")
  await staff.getByRole("button", { name: "Save booking" }).click()
  await staff.getByLabel("Rider's name").fill("Juan D.")
  await staff.getByLabel("Rider's mobile number").fill("900 000 0009")
  await staff.getByRole("button", { name: "Save rider" }).click()
  await staff.getByRole("button", { name: "Mark picked up" }).click()
  await staff.getByRole("button", { name: "Mark delivered" }).click()
  await expect(staff.getByText(/^Delivered at \d{1,2}(:\d{2})? [AP]M\. The order is completed\.$/)).toBeVisible()
  await front(consumer)
  await consumer.goto(fallback.orderUrl)
  await expect(consumer.getByRole("heading", { name: /^Delivered at \d{1,2}(:\d{2})? [AP]M$/ })).toBeVisible({ timeout: 20_000 })
  const rows = await db.query(`SELECT provider, status FROM deliveries WHERE order_id = $1 ORDER BY created_at`, [fallback.orderId])
  expect(rows.rows).toEqual([
    { provider: "test_courier", status: "canceled" },
    { provider: "staff_maxim", status: "delivered" },
  ])
})
