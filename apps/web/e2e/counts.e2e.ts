import { expect, test, type Browser, type Page } from "@playwright/test"
import pg from "pg"

// B7's counts (docs/event-shop/04-build-plan-and-designs.md §2; 01 §2.14, §5.10), on a phone: a signed-out
// visitor opens the demo market's page and a product sheet, each counted once from the browser; then the admin
// counts page shows that visit and that product view, and anyone but an admin gets 403.
//
// Needs the API, the web app and `pnpm db:seed` (the live Kalachuchi Weekday Market). Signs in twice (admin@ and
// consumer@): the API allows 5 sign-ins in 5 minutes from one address.

test.use({ viewport: { width: 375, height: 812 } })

const market = "/events/kalachuchi-weekday-market/shop"
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })

test.beforeAll(async () => {
  await db.connect()
})

test.afterAll(async () => {
  await db.end()
})

// Today's (Manila) counts at the demo market: page visits, and the Denim jacket's sheet opens.
async function today() {
  const { rows } = await db.query<{ visits: number; jacket: number }>(
    `SELECT COALESCE(sum(v.count) FILTER (WHERE v.product_id IS NULL), 0)::int AS visits,
            COALESCE(sum(v.count) FILTER (WHERE p.name = 'Denim jacket'), 0)::int AS jacket
     FROM market_view_counts v JOIN events e ON e.id = v.event_id LEFT JOIN products p ON p.id = v.product_id
     WHERE e.slug = 'kalachuchi-weekday-market' AND v.day = (now() AT TIME ZONE 'Asia/Manila')::date`
  )
  return rows[0]!
}

// Over all days, as the counts page sums them.
async function totals() {
  const { rows } = await db.query<{ visits: number; views: number }>(
    `SELECT COALESCE(sum(count) FILTER (WHERE product_id IS NULL), 0)::int AS visits, COALESCE(sum(count) FILTER (WHERE product_id IS NOT NULL), 0)::int AS views
     FROM market_view_counts WHERE event_id = (SELECT id FROM events WHERE slug = 'kalachuchi-weekday-market')`
  )
  return rows[0]!
}

const counted = (page: Page) => page.waitForResponse((r) => r.url().includes("/market/views") && r.request().method() === "POST")

async function signIn(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage()
  await page.goto("/login")
  await expect(async () => {
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_PASSWORD!)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  return page
}

test("a market visit and a product view show on the admin counts page, which is for admins only", async ({ browser }) => {
  const before = await today()

  // 1. A signed-out visitor: the market page, then a booth and its Denim jacket.
  const visitor = await (await browser.newContext()).newPage()
  const visit = counted(visitor)
  await visitor.goto(market)
  expect((await visit).status()).toBe(204)
  await visitor.getByRole("article", { name: "Lola's Ukay" }).getByRole("link", { name: /Lola's Ukay/ }).click()
  const view = counted(visitor)
  await visitor.getByRole("button", { name: /Denim jacket/ }).first().click()
  await expect(visitor.getByRole("dialog", { name: "Denim jacket" })).toBeVisible()
  expect((await view).status()).toBe(204)
  // Once each, also with development's double effects.
  await visitor.waitForTimeout(1_000)
  expect(await today()).toEqual({ visits: before.visits + 1, jacket: before.jacket + 1 })

  // 2. Staff see them on Counts, next to Deliveries in the admin menu.
  const staff = await signIn(browser, "admin@creavent.test")
  await staff.goto("/admin/counts")
  await expect(staff.getByRole("heading", { level: 1, name: "Counts" })).toBeVisible()
  await staff.getByLabel("Event", { exact: true }).selectOption({ label: "Kalachuchi Weekday Market" })
  const { visits, views } = await totals()
  const h1 = staff.getByRole("region", { name: /^H1 / })
  await expect(h1.getByRole("row", { name: /^Kalachuchi Weekday Market/ })).toHaveText(`Kalachuchi Weekday Market${visits.toLocaleString("en-PH")}${views.toLocaleString("en-PH")}`)
  await expect(staff.getByRole("region", { name: /^H4 / }).getByRole("group", { name: "Booked without staff" })).toBeVisible()
  expect(await staff.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  // 3. Anyone else: 403 from the API.
  const shopper = await signIn(browser, "consumer@creavent.test")
  expect((await shopper.request.get("/api/admin/counts")).status()).toBe(403)
  expect((await visitor.request.get("/api/admin/counts")).status()).toBe(401)
})
