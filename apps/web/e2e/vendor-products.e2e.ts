import { expect, test, type Browser } from "@playwright/test"
import pg from "pg"

// B2's milestone (docs/event-shop/04-build-plan-and-designs.md §2), on a phone:
// a vendor adds three products with prices (two in a row), reorders them, stops
// and restarts listing one from its row,
// marks one "Sold out today", and they show on the vendor's public page.
// Uses the seeded vendor2@creavent.test (Tahi-Tahi PH, Handmade and crafts),
// whose live products are deleted first so the test can run again. No photos: photo
// uploads need the R2 dev buckets, and the API tests cover attaching them.

test.use({ viewport: { width: 375, height: 812 } })

const email = "vendor2@creavent.test"
const products = [
  { name: "Abaca tote", price: "1,200" },
  { name: "Banig placemats", price: "600" },
  { name: "Woven coin purse", price: "250" },
]

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })

test.beforeAll(async () => {
  await db.connect()
  // A soft delete, as the app does: order items will point at products (B4).
  await db.query(
    `UPDATE products SET deleted_at = now() WHERE deleted_at IS NULL AND vendor_profile_id = (SELECT vp.id FROM vendor_profiles vp JOIN users u ON u.id = vp.user_id WHERE u.email = $1)`,
    [email]
  )
})

test.afterAll(async () => {
  await db.end()
})

async function signIn(browser: Browser, address: string, pass: string) {
  const page = await browser.newPage()
  await page.goto("/login")
  // Retried until React has hydrated the form (slow on a dev server).
  await expect(async () => {
    await page.getByLabel("Email").fill(address)
    await page.getByLabel("Password", { exact: true }).fill(pass)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  return page
}

test("a vendor lists three products, reorders them, marks one sold out, and they show on their page", async ({ browser }) => {
  const page = await signIn(browser, email, process.env.SEED_PASSWORD!)

  // On a phone, Products is reached from Profile (02 §3.4).
  await page.getByRole("navigation", { name: "Vendor tabs" }).getByRole("link", { name: "Profile" }).click()
  await page.getByRole("link", { name: "Products" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible()
  await expect(page.getByText("Add the things you sell.", { exact: false })).toBeVisible()

  for (const [i, p] of products.entries()) {
    // The third is typed straight after Save and add another.
    if (i < 2) await page.getByRole("link", { name: "Add a product" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Add a product" })).toBeVisible()
    // Empty each time, not holding the last product, and no category to pick:
    // the shop has one.
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("")
    await expect(page.getByLabel("Price")).toHaveValue("")
    await expect(page.getByLabel("Category")).toHaveCount(0)
    if (p === products[0]) {
      // Saving without a price focuses Price, and its error stays above the
      // Save bar and the tab bar (02 §3.6: a sticky bar never hides a focused control).
      await page.getByLabel("Name", { exact: true }).fill(p.name)
      await page.getByRole("button", { name: "Save product" }).click()
      await expect(page.locator("#price-error")).toHaveText("Enter a price")
      await expect(page.getByLabel("Price")).toBeFocused()
      const error = (await page.locator("#price-error").boundingBox())!
      const bar = (await page.getByRole("button", { name: "Save product" }).locator("xpath=..").boundingBox())!
      expect(error.y + error.height).toBeLessThanOrEqual(bar.y)
    }
    await page.getByLabel("Name", { exact: true }).fill(p.name)
    await page.getByLabel("Price").fill(p.price)
    await page.getByRole("button", { name: i === 1 ? "Save and add another" : "Save product" }).click()
    await expect(page.getByText(`${p.name} is listed.`)).toBeVisible()
    if (i !== 1) await expect(page.getByRole("article", { name: p.name })).toBeVisible()
  }
  const names = page.getByRole("article").getByRole("link")
  await expect(names).toHaveText(["Abaca tote", "Banig placemats", "Woven coin purse"])

  // The search narrows the list as it is typed.
  const box = page.getByRole("searchbox", { name: "Search your products" })
  await box.fill("PURSE woven")
  await expect(names).toHaveText(["Woven coin purse"])
  await box.fill("lamp")
  await page.getByRole("button", { name: "Clear search" }).click()
  await expect(names).toHaveText(["Abaca tote", "Banig placemats", "Woven coin purse"])

  // Move up on the third product swaps it with the second.
  await page.getByRole("button", { name: "Move Woven coin purse up" }).click()
  await expect(names).toHaveText(["Abaca tote", "Woven coin purse", "Banig placemats"])
  await expect(page.getByText("Woven coin purse moved to 2 of 3.")).toBeAttached()

  const tote = page.getByRole("article", { name: "Abaca tote" })
  await tote.getByRole("switch", { name: "Sold out today" }).click()
  await expect(page.getByText("Abaca tote is sold out until the end of today.")).toBeVisible()
  await expect(tote.getByRole("switch", { name: "Sold out today" })).toHaveAttribute("aria-checked", "true")

  // Stop listing and List again from the row's menu; Delete asks first.
  const purse = page.getByRole("article", { name: "Woven coin purse" })
  const actions = purse.getByRole("button", { name: "Actions for Woven coin purse" })
  await actions.click()
  await page.getByRole("menuitem", { name: "Stop listing" }).click()
  await expect(purse.getByText("Not listed")).toBeVisible()
  await actions.click()
  await page.getByRole("menuitem", { name: "List again" }).click()
  await expect(purse.getByText("Listed", { exact: true })).toBeVisible()
  await actions.click()
  await page.getByRole("menuitem", { name: "Delete product" }).click()
  await page.getByRole("dialog", { name: "Delete Woven coin purse?" }).getByRole("button", { name: "Keep it" }).click()
  // The page takes taps again once the dialog is gone.
  await actions.click()
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Escape")

  // The public vendor page, in the vendor's order.
  await page.goto("/vendors/tahi-tahi-ph")
  const section = page.getByRole("region", { name: "Products" })
  await expect(section.getByRole("heading", { level: 3 })).toHaveText(["Abaca tote", "Woven coin purse", "Banig placemats"])
  const first = section.getByRole("listitem").first()
  await expect(first.getByText("₱1,200")).toBeVisible()
  await expect(first.getByText("Sold out today")).toBeVisible()
  await expect(section.getByRole("listitem").nth(1).getByText("Sold out today")).toHaveCount(0)
  await expect(section.getByText("3 products")).toBeVisible()
})
