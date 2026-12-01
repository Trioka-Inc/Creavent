import { expect, test } from "@playwright/test"
import pg from "pg"

// B3b's milestone (docs/event-shop/04-build-plan-and-designs.md §2, B3), on a
// phone, shops first (B3c): a signed-out visitor opens a market's online page,
// browses its shops and every item, sees food marked "Buy at the booth", opens
// a vendor's booth and a product, and sees "Sold out today" on a sold-out
// product. And from the home page, Shop today leads to a booth. Uses the seeded
// Kalachuchi Weekday Market (`pnpm db:seed` keeps it running). The vendor
// marks the product sold out through the API first, as the app does, so the
// cached page is refreshed for this run. No R2 buckets needed.

test.use({ viewport: { width: 375, height: 812 } })

const market = "/events/kalachuchi-weekday-market"

test.beforeAll(async ({ request, baseURL }) => {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await db.connect()
  const { rows } = await db.query<{ id: string }>(
    `SELECT p.id FROM products p JOIN vendor_profiles vp ON vp.id = p.vendor_profile_id JOIN users u ON u.id = vp.user_id
     WHERE u.email = 'vendor@creavent.test' AND p.name = 'Corduroy pants' AND p.deleted_at IS NULL`
  )
  await db.end()
  const signIn = await request.post("/api/auth/sign-in/email", {
    headers: { origin: baseURL! },
    data: { email: "vendor@creavent.test", password: process.env.SEED_PASSWORD },
  })
  expect(signIn.ok(), await signIn.text()).toBe(true)
  const soldOut = await request.put(`/api/vendor/products/${rows[0]!.id}/sold-out`, { headers: { origin: baseURL! }, data: { soldOut: true } })
  expect(soldOut.ok(), await soldOut.text()).toBe(true)
})

test("a visitor browses a market online, its food, a booth and a sold-out product", async ({ browser }) => {
  // A fresh context: signed out.
  const page = await browser.newPage()

  // The way in: the Shop online card on the event page.
  await page.goto(market)
  await page.getByRole("region", { name: "Shop online" }).getByRole("link", { name: "Shop online" }).click()
  await expect(page).toHaveURL(`${market}/shop`)
  await expect(page.getByRole("heading", { level: 1, name: "Kalachuchi Weekday Market" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  // Shops first, with their booth numbers; a shop that only sells food is marked.
  const lola = page.getByRole("article", { name: "Lola's Ukay" })
  await expect(lola.getByText("K-01")).toBeVisible()
  await expect(page.getByRole("article", { name: "Kape Dabaw" }).getByText("Buy at the booth")).toBeVisible()
  await expect(lola.getByText("Buy at the booth")).toHaveCount(0)

  // Every item in one grid: sold out and food are marked.
  const show = page.getByRole("navigation", { name: "Show" })
  await show.getByRole("link", { name: /^Items/ }).click()
  await expect(page).toHaveURL(/view=items/)
  await expect(page.getByRole("link", { name: /Corduroy pants/ }).getByText("Sold out today")).toBeVisible()
  await expect(page.getByRole("link", { name: /Cold brew/ }).getByText("Buy at the booth")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  // Search covers the items, and keeps the view.
  await page.getByRole("searchbox", { name: "Search this market" }).fill("denim")
  await page.getByRole("searchbox", { name: "Search this market" }).press("Enter")
  await expect(page).toHaveURL(/q=denim/)
  await expect(page).toHaveURL(/view=items/)
  await expect(page.getByRole("link", { name: /Denim jacket/ })).toBeVisible()
  await expect(page.getByRole("link", { name: /Cold brew/ })).toHaveCount(0)
  await page.getByRole("searchbox", { name: "Search this market" }).fill("")
  await page.getByRole("searchbox", { name: "Search this market" }).press("Enter")
  await show.getByRole("link", { name: /^Shops/ }).click()
  await expect(page).not.toHaveURL(/view=items/)

  // A category chip keeps only the vendors selling in it.
  await page.getByRole("group", { name: "Filter by category" }).getByRole("link", { name: /^Food and drinks/ }).click()
  await expect(page.getByRole("article")).toHaveCount(1)
  await expect(page.getByRole("article", { name: "Kape Dabaw" })).toBeVisible()

  // Search finds a product across the market.
  await page.getByRole("searchbox", { name: "Search this market" }).fill("denim")
  await page.getByRole("searchbox", { name: "Search this market" }).press("Enter")
  await expect(page.getByText("Nothing matches “denim”.")).toBeVisible()
  await page.getByRole("link", { name: "Clear search" }).click()
  await page.getByRole("group", { name: "Filter by category" }).getByRole("link", { name: /^All/ }).click()

  // Lola's booth, then a product's details in the sheet.
  await page.getByRole("article", { name: "Lola's Ukay" }).getByRole("link", { name: /Lola's Ukay/ }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Lola's Ukay" })).toBeVisible()
  await page.getByRole("button", { name: /Denim jacket/ }).click()
  const sheet = page.getByRole("dialog", { name: "Denim jacket" })
  await expect(sheet.getByText("₱450")).toBeVisible()
  await expect(sheet.getByText("Light wash, size M. No stains or tears.")).toBeVisible()
  await expect(page).toHaveURL(/\?product=/)
  await sheet.getByRole("button", { name: "Close" }).click()
  await expect(sheet).toBeHidden()

  // The sold-out product says so in its details too.
  await page.getByRole("button", { name: /Corduroy pants/ }).click()
  await expect(page.getByRole("dialog", { name: "Corduroy pants" }).getByText("Sold out today")).toBeVisible()
  await page.keyboard.press("Escape")

  // An item on the market page opens that product in the booth.
  await page.getByRole("link", { name: "Kalachuchi Weekday Market" }).click()
  await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: /^Items/ }).click()
  await page.getByRole("link", { name: /Cold brew/ }).click()
  await expect(page.getByRole("dialog", { name: "Cold brew, 350 ml" }).getByText("Buy at the booth")).toBeVisible()
})

test("a shopper goes from the home page to a booth at today's market", async ({ browser }) => {
  const page = await browser.newPage()

  await page.goto("/")
  const today = page.getByRole("region", { name: "Shop today" })
  await expect(today.getByRole("link", { name: /Kalachuchi Weekday Market/ })).toHaveAttribute("href", `${market}/shop`)
  // The live status: open during market hours, closed outside them.
  await expect(today.getByText(/^(Open now|Closed now)$/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  // One tap on a shop in the rail opens its booth.
  await today.getByRole("article", { name: "Lola's Ukay" }).getByRole("link").click()
  await expect(page).toHaveURL(`${market}/shop/lolas-ukay`)
  await expect(page.getByRole("heading", { level: 1, name: "Lola's Ukay" })).toBeVisible()
  await expect(page.getByRole("button", { name: /Denim jacket/ })).toBeVisible()
})
