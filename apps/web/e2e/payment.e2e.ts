import { expect, test, type Browser, type Page } from "@playwright/test"
import pg from "pg"

import { FakeMaya } from "./fake-maya"

// B5's milestone (docs/event-shop/04-build-plan-and-designs.md §2), on phones, with a fake Maya: the vendor
// accepts; the consumer pays, the payment doesn't go through, Try again makes a new checkout, and it is paid
// (the vendor's card says so). A second accepted order is left unpaid: at pay_by the worker cancels its
// checkout at Maya and the order ends "Time to pay ran out".
//
// Needs the built API and worker started with MAYA_API_BASE=http://127.0.0.1:4015 (this test's fake
// Maya), ORDER_PAY_MINUTES=2 and ORDER_CUTOFF_MINUTES=0, the web app, and `pnpm db:seed`. It opens the live
// market's hours to the whole day in the database, so it runs at any hour. Uses consumer@ and vendor@
// (Lola's Ukay) and cancels consumer@'s open orders there first, so it can run again.

test.use({ viewport: { width: 375, height: 812 } })
test.setTimeout(600_000)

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
  await db.query(`UPDATE order_payments SET status = 'expired', expired_at = now() WHERE status IN ('pending', 'failed') AND order_id IN (SELECT id FROM orders WHERE status = 'canceled')`)
  // Checkouts of earlier runs lived in that run's fake Maya: none is left open for the worker to end.
  await db.query(`UPDATE order_payments SET provider_status = 'PAYMENT_CANCELLED' WHERE status = 'expired' AND provider_checkout_id IS NOT NULL`)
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
  const page = await browser.newPage()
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

// Each person has their own phone: a page covered by the other window is hidden to Chrome, which pauses
// its polling, as a locked phone would. So each page comes to the front before it is used.
async function orderAndAccept(consumer: Page, vendor: Page, product: string) {
  await consumer.bringToFront()
  await consumer.goto(booth)
  await consumer.getByRole("button", { name: new RegExp(product) }).first().click()
  await consumer.getByRole("dialog", { name: product }).getByRole("button", { name: "Add to basket" }).click()
  await consumer.getByRole("link", { name: "Review order" }).click()
  await consumer.getByRole("button", { name: /^Place order · ₱/ }).click()
  await consumer.waitForURL(/\/orders\/[0-9a-f-]{36}$/)
  const orderUrl = consumer.url()
  await vendor.bringToFront()
  await vendor.getByRole("alertdialog", { name: "New order" }).getByRole("button", { name: "Accept" }).click({ timeout: 30_000 })
  await expect(vendor.getByRole("alertdialog", { name: "Order accepted" }).getByText(/^Set the items aside until \d{1,2}(:\d{2})? [AP]M\. The customer pays next\.$/)).toBeVisible()
  await expect(vendor.getByRole("alertdialog")).toBeHidden({ timeout: 20_000 })
  await consumer.bringToFront()
  await expect(consumer.getByRole("heading", { name: "Lola's Ukay accepted your order" })).toBeVisible({ timeout: 20_000 })
  return orderUrl
}

// Pay, then Maya's page (the fake), then back with Maya's redirect for the outcome.
async function payAtMaya(consumer: Page, button: string, outcome: "success" | "failure", status: string) {
  const before = maya.checkouts.length
  await consumer.getByRole("button", { name: button }).click()
  await consumer.waitForURL(/payments-web-sandbox\.maya\.ph\/v2\/checkout\?id=/)
  await expect(consumer.getByRole("heading", { name: "Maya sandbox checkout (fake)" })).toBeVisible()
  expect(maya.checkouts).toHaveLength(before + 1)
  const checkout = maya.last()
  checkout.status = status
  await consumer.goto(checkout.redirectUrl[outcome])
  return checkout
}

test("a consumer pays after acceptance, tries again after a failed payment, and an unpaid order ends at pay_by", async ({ browser }) => {
  const vendor = await signIn(browser, "vendor@creavent.test")
  await vendor.goto("/vendor/orders")
  await vendor.getByRole("button", { name: "Turn on sound" }).click()
  await vendor.getByRole("button", { name: "Yes", exact: true }).click()
  const consumer = await signIn(browser, "consumer@creavent.test")
  await FakeMaya.hostedPage(consumer)

  // 1. Accepted: the pay state, plain countdown, test mode note.
  await orderAndAccept(consumer, vendor, "Denim jacket")
  await expect(consumer.getByRole("timer")).toHaveText(/^\d:\d\d left$/)
  await expect(consumer.getByRole("note")).toContainText("don't use Google Pay with a real card")
  const payButton = consumer.getByRole("button", { name: /^Pay ₱/ })
  const total = (await payButton.textContent())!.replace("Pay ", "")

  // 2. The payment doesn't go through: Try again.
  const first = await payAtMaya(consumer, `Pay ${total}`, "failure", "PAYMENT_FAILED")
  expect(Number(first.totalAmount)).toBe(Number(total.replace(/[₱,]/g, "")))
  expect(first.totalAmount).toMatch(/^\d+\.\d{2}$/)
  await expect(consumer.getByRole("heading", { name: "Your payment didn't go through" })).toBeVisible({ timeout: 20_000 })
  await expect(consumer).toHaveURL(/\/orders\/[0-9a-f-]{36}$/)

  // 3. Try again makes a new checkout, with a new reference, and this one is paid.
  const second = await payAtMaya(consumer, "Try again", "success", "PAYMENT_SUCCESS")
  expect(second.id).not.toBe(first.id)
  expect(second.reference).not.toBe(first.reference)
  await expect(consumer.getByRole("heading", { name: "Paid. We're booking a rider." })).toBeVisible({ timeout: 30_000 })
  await expect(consumer.getByText(/^Paid ₱[\d,.]+ · Maya Wallet \(test\) · /)).toBeVisible()
  expect(maya.keys.filter((k) => k.startsWith("POST /checkout/v1/checkouts")).every((k) => k.endsWith("pk-"))).toBe(true)
  expect(maya.keys.filter((k) => k.includes("/payments/v1/")).every((k) => k.endsWith("sk-"))).toBe(true)
  await vendor.bringToFront()
  await expect(vendor.getByText("Paid. Get it ready. We're booking a rider.").first()).toBeVisible({ timeout: 20_000 })

  // 4. Accepted and not paid: at pay_by (2 minutes) plus the 2-minute grace, the worker cancels the checkout
  // at Maya and the order ends.
  await orderAndAccept(consumer, vendor, "Linen button-down")
  await consumer.getByRole("button", { name: /^Pay ₱/ }).click()
  await consumer.waitForURL(/payments-web-sandbox\.maya\.ph/)
  const unpaid = maya.last()
  await consumer.goBack()
  await expect(consumer.getByRole("heading", { name: "Time to pay ran out" })).toBeVisible({ timeout: 420_000 })
  expect(unpaid.status).toBe("PAYMENT_CANCELLED")
  await expect(consumer.getByText("Nothing was charged. Lola's Ukay has been told.")).toBeVisible()
})
