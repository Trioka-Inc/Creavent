import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test"
import pg from "pg"

import { FakeMaya } from "./fake-maya"

// B6's milestone (docs/event-shop/04-build-plan-and-designs.md §2), on phones, with a fake Maya: a consumer
// orders, the vendor accepts, the consumer pays, and the paid order waits in the staff console. Staff copy
// the recipient phone, book it in Maxim by hand (the booking reference and the fare), add the rider, and mark
// it picked up and delivered. The consumer sees each status and the rider card; the vendor sees the rider
// coming; the order ends completed.
//
// Needs the built API started with MAYA_API_BASE=http://127.0.0.1:4015 (this test's fake Maya, or the port in
// FAKE_MAYA_PORT), ORDER_CUTOFF_MINUTES=0 and DELIVERY_PROVIDER=staff_maxim (the test courier is the default since
// B8; automatic-delivery.e2e.ts tests it), the web app, and `pnpm db:seed`. It opens the live market's
// hours to the whole day in the database, so it runs at any hour. Uses consumer@, vendor@ (Lola's Ukay) and
// admin@, and cancels consumer@'s open orders there first, so it can run again. It signs in three times, and
// the API allows 5 sign-ins in 5 minutes from one address: wait 5 minutes between runs, or restart the API.

test.use({ viewport: { width: 375, height: 812 } })
test.setTimeout(300_000)

const FAKE_PORT = Number(process.env.FAKE_MAYA_PORT ?? 4015)
const booth = "/events/kalachuchi-weekday-market/shop/lolas-ukay"
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
const maya = new FakeMaya()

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
  await maya.start(FAKE_PORT)
})

test.afterAll(async () => {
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

// Each person has their own phone: a page covered by the other window is hidden to Chrome, which pauses its
// polling, as a locked phone would. So each page comes to the front before it is used.
async function front(page: Page) {
  await page.bringToFront()
  return page
}

test("staff book a paid order in Maxim by hand, and the consumer follows it to delivered", async ({ browser }) => {
  const vendor = await signIn(browser, "vendor@creavent.test")
  await vendor.goto("/vendor/orders")
  await vendor.getByRole("button", { name: "Turn on sound" }).click()
  await vendor.getByRole("button", { name: "Yes", exact: true }).click()
  const consumer = await signIn(browser, "consumer@creavent.test")
  await FakeMaya.hostedPage(consumer)
  const staff = await signIn(browser, "admin@creavent.test", { permissions: ["clipboard-read", "clipboard-write"] })

  // 1. Order, accept, pay (the fake Maya says paid).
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

  // 2. The paid order waits in the console's Needs staff, and its page has the copy blocks.
  await front(staff)
  await staff.goto("/admin/deliveries")
  const card = staff.getByRole("article", { name: number })
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card.getByText("Maxim, by staff")).toBeVisible()
  await card.getByRole("link", { name: number }).click()
  await expect(staff.getByRole("heading", { level: 1, name: number })).toBeVisible()
  const recipient = staff.getByRole("region", { name: "3 Recipient phone" })
  await recipient.getByRole("button", { name: "Copy" }).click()
  await expect(recipient.getByRole("button", { name: "Copied" })).toBeVisible()
  expect(await staff.evaluate(() => navigator.clipboard.readText())).toMatch(/^09\d{9}$/)

  // 3. Booked in Maxim: the reference and the fare. Then the rider. A new reference each run: one Maxim
  // reference can't be on two deliveries.
  const reference = `MX-E2E-${Date.now()}`
  await staff.getByLabel("Maxim booking reference").fill(reference)
  await staff.getByLabel("Fare").fill("82.50")
  await staff.getByRole("button", { name: "Save booking" }).click()
  await staff.getByLabel("Rider's name").fill("Juan D.")
  await staff.getByLabel("Rider's mobile number").fill("900 000 0009")
  await staff.getByLabel("Plate").fill("abc 1234")
  await staff.getByRole("button", { name: "Save rider" }).click()
  await expect(staff.getByRole("button", { name: "Mark picked up" })).toBeVisible()

  // 4. The consumer sees the rider card within a refresh; the vendor sees the rider coming.
  await front(consumer)
  await consumer.goto(orderUrl)
  await expect(consumer.getByRole("heading", { name: "Your rider: Juan D. · ABC 1234" })).toBeVisible({ timeout: 20_000 })
  await expect(consumer.getByRole("link", { name: "Call rider" })).toHaveAttribute("href", "tel:+639000000009")
  await expect(consumer.getByText("Rider assigned").first()).toBeVisible()
  await front(vendor)
  await vendor.goto(`/vendor/orders/${orderUrl.split("/").pop()}`)
  await expect(vendor.getByText("Rider coming: Juan D. · ABC 1234. Hand the order to this rider.")).toBeVisible({ timeout: 20_000 })

  // 5. Picked up, then delivered: the order completes.
  await front(staff)
  await staff.getByRole("button", { name: "Mark picked up" }).click()
  await front(consumer)
  await expect(consumer.getByRole("heading", { name: "On the way to you" })).toBeVisible({ timeout: 20_000 })
  await front(staff)
  await staff.getByRole("button", { name: "Mark delivered" }).click()
  await expect(staff.getByText(/^Delivered at \d{1,2}(:\d{2})? [AP]M\. The order is completed\.$/)).toBeVisible()
  await front(consumer)
  await expect(consumer.getByRole("heading", { name: /^Delivered at \d{1,2}(:\d{2})? [AP]M$/ })).toBeVisible({ timeout: 20_000 })
  const { rows } = await db.query(`SELECT o.status, d.status AS delivery, d.external_ref, d.fare_amount FROM orders o JOIN deliveries d ON d.order_id = o.id WHERE o.id = $1`, [orderUrl.split("/").pop()])
  expect(rows).toEqual([{ status: "completed", delivery: "delivered", external_ref: reference, fare_amount: "82.50" }])
})
