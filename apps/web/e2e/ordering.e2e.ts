import { expect, test, type Browser, type Page } from "@playwright/test"
import pg from "pg"

// B4's milestone (docs/event-shop/04-build-plan-and-designs.md §2), on phones:
// during market hours a consumer orders from one booth; the vendor's page shows
// the full-screen alert; the vendor accepts, sees the confirmation, uses Undo,
// accepts again; the consumer's order page shows it accepted. A second order is
// declined with "Out of stock" and the consumer sees why. A third, unanswered,
// expires at accept_by.
//
// Needs `pnpm dev`, the worker, and `pnpm db:seed` (the live market,
// Kalachuchi Weekday Market, takes orders from 6 AM to 10:30 PM Manila). Run
// the API and the worker with ORDER_ACCEPT_MINUTES=1 so the expiry happens
// within about 2 minutes (the job runs every minute). Uses consumer@ and
// vendor@ (Lola's Ukay); it cancels consumer@'s waiting orders there first, so
// it can run again.

test.use({ viewport: { width: 375, height: 812 } })
test.setTimeout(480_000)

const market = "kalachuchi-weekday-market"
const booth = `/events/${market}/shop/lolas-ukay`
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })

test.beforeAll(async () => {
  await db.connect()
  await db.query(
    `UPDATE orders SET status = 'canceled', canceled_by = 'consumer', canceled_at = now()
     WHERE status IN ('placed', 'accepted') AND consumer_user_id = (SELECT id FROM users WHERE email = 'consumer@creavent.test')
       AND vendor_profile_id = (SELECT id FROM vendor_profiles WHERE slug = 'lolas-ukay')`
  )
})

test.afterAll(async () => {
  await db.end()
})

async function signIn(browser: Browser, email: string) {
  const page = await browser.newPage()
  await page.goto("/login")
  await expect(async () => {
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_PASSWORD!)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  return page
}

// Each person has their own phone: a page covered by the other window is
// hidden to Chrome on Windows, which pauses its polling and animations, as a
// locked phone would. So each page comes to the front before it is used.
async function order(page: Page, product: string) {
  await page.bringToFront()
  await page.goto(booth)
  await page.getByRole("button", { name: new RegExp(product) }).first().click()
  const sheet = page.getByRole("dialog", { name: product })
  await sheet.getByRole("button", { name: "Add to basket" }).click()
  await page.getByRole("link", { name: "Review order" }).click()
  await expect(page.getByRole("heading", { name: "Review your order" })).toBeVisible()
  await expect(page.getByText(/^Delivery ₱\d+ · [\d.]+ km$/)).toBeVisible()
  await page.getByRole("button", { name: /^Place order · ₱/ }).click()
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/)
  await expect(page.getByRole("heading", { name: "Waiting for Lola's Ukay" })).toBeVisible()
}

test("a consumer orders from a booth, and the vendor accepts with Undo, declines one, and misses one", async ({ browser }) => {
  const vendor = await signIn(browser, "vendor@creavent.test")
  await vendor.goto("/vendor/orders")
  await expect(vendor.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible()
  await vendor.getByRole("button", { name: "Turn on sound" }).click()
  await vendor.getByRole("button", { name: "Yes", exact: true }).click()

  const consumer = await signIn(browser, "consumer@creavent.test")

  // 1. Placed, then accepted with Undo in between.
  await order(consumer, "Denim jacket")
  await vendor.bringToFront()
  const alert = vendor.getByRole("alertdialog", { name: "New order" })
  await expect(alert).toBeVisible({ timeout: 20_000 })
  await expect(alert.getByText("Denim jacket")).toBeVisible()
  await alert.getByRole("button", { name: "Accept" }).click()
  const accepted = vendor.getByRole("alertdialog", { name: "Order accepted" })
  await expect(accepted).toBeVisible()
  await accepted.getByRole("button", { name: /^Undo/ }).click()
  await expect(vendor.getByRole("alertdialog", { name: "New order" })).toBeVisible()
  await vendor.getByRole("alertdialog", { name: "New order" }).getByRole("button", { name: "Accept" }).click()
  await expect(vendor.getByRole("alertdialog", { name: "Order accepted" })).toBeVisible()
  // The accept is sent when the 10-second Undo ends, and the confirmation closes.
  await expect(vendor.getByRole("alertdialog")).toBeHidden({ timeout: 20_000 })
  await consumer.bringToFront()
  await expect(consumer.getByRole("heading", { name: "Lola's Ukay accepted your order" })).toBeVisible({ timeout: 20_000 })
  // B5: the order page now offers Pay once the vendor accepts.
  await expect(consumer.getByRole("button", { name: /^Pay ₱/ })).toBeVisible()

  // 2. Declined with "Out of stock": the consumer sees why.
  await order(consumer, "Linen button-down")
  await vendor.bringToFront()
  await vendor.getByRole("alertdialog", { name: "New order" }).getByRole("button", { name: "Decline" }).click()
  const why = vendor.getByRole("dialog", { name: "Why can't you take this order?" })
  await why.getByRole("radio", { name: "Out of stock" }).check()
  await why.getByRole("button", { name: "Decline order" }).click()
  await consumer.bringToFront()
  await expect(consumer.getByRole("heading", { name: "Lola's Ukay can't take this order" })).toBeVisible({ timeout: 20_000 })
  await expect(consumer.getByText("An item in your order is out of stock.")).toBeVisible()

  // 3. Not answered: it expires at accept_by (ORDER_ACCEPT_MINUTES=1) by the every-minute job.
  await order(consumer, "Vintage tote")
  await vendor.bringToFront()
  await vendor.getByRole("alertdialog", { name: "New order" }).getByRole("button", { name: "Not now" }).click()
  await consumer.bringToFront()
  await expect(consumer.getByRole("heading", { name: "Lola's Ukay didn't answer in time" })).toBeVisible({ timeout: 240_000 })
})
