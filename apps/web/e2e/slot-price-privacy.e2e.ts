import { expect, test, type Browser, type Page } from "@playwright/test"

// B1, slot price privacy (docs/event-shop/04-build-plan-and-designs.md §2, 02
// P1): the organizer sets Lanang Holiday Flea to approved vendors only; a
// rival organizer who also holds the vendor role, with no application there,
// sees no price on Browse events, the event page or the apply form, and the
// API sends none; an approved vendor still sees them. Runs on a phone width
// against a running app and a seeded database (README), with seed accounts.

test.use({ viewport: { width: 375, height: 812 } })

const password = process.env.SEED_PASSWORD ?? ""
const slug = "lanang-holiday-flea"
const name = "Lanang Holiday Flea"
const hidden = "Price shared after approval"

async function signIn(browser: Browser, email: string) {
  const page = await browser.newPage()
  await page.goto("/login")
  // Retried until React has hydrated the form (slow on a dev server).
  await expect(async () => {
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(password)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  return page
}

// A response through the web app's /api proxy, as the page gets it.
async function get(page: Page, path: string) {
  return page.evaluate(async (path) => {
    const res = await fetch(path)
    if (!res.ok) throw new Error(`GET ${path}: ${res.status}`)
    return res.text()
  }, path)
}

// What a viewer may not see: no price on screen, and no price key in the JSON.
async function expectNoPrices(page: Page, path: string) {
  await expect(page.getByText(/₱/)).toHaveCount(0)
  const json = await get(page, path)
  expect(json).toContain('"pricesHidden":true')
  expect(json).not.toMatch(/"(feeRange|price)":/)
}

test.beforeAll(() => {
  if (!password) throw new Error("Set SEED_PASSWORD in apps/api/.env and seed the database (README)")
})

test("on an approved vendors event, only approved vendors see slot prices", async ({ browser }) => {
  // 1. The organizer picks Approved vendors only on the Slots tab.
  const org = await signIn(browser, "organizer@creavent.test")
  const events = JSON.parse(await get(org, "/api/organizer/events")) as { upcoming: { id: string; slug: string }[] }
  const event = events.upcoming.find((e) => e.slug === slug)
  if (!event) throw new Error(`${name} isn't seeded`)
  await org.goto(`/organizer/events/${event.id}?tab=slots`)
  const group = org.getByRole("radiogroup", { name: "Who sees slot prices" })
  const all = group.getByRole("radio", { name: /All vendors on Creavent/ })
  const approvedOnly = group.getByRole("radio", { name: /Approved vendors only/ })
  // The radios show the saved setting, so they change once the save answers.
  // From all vendors first, so the switch happens on every run.
  if (!(await all.isChecked())) {
    await all.click()
    await expect(org.getByText("Saved. All vendors see your slot prices.")).toBeVisible()
    await expect(all).toBeChecked()
  }
  await approvedOnly.click()
  await expect(org.getByText("Saved. Only approved vendors see your slot prices.")).toBeVisible()
  await expect(approvedOnly).toBeChecked()
  await expect(org.getByText("Vendors who already saw your prices may have noted them.")).toBeVisible()

  // Preview as vendor shows the hidden view.
  await org.goto(`/events/${slug}?preview=vendor`)
  await expect(org.getByText("Preview: vendors you haven't approved see 'Price shared after approval'.")).toBeVisible()
  await expectNoPrices(org, `/api/events/${slug}?as=vendor`)

  // 2. A rival organizer with the vendor role and no application here.
  const rival = await signIn(browser, "organizer2@creavent.test")
  await rival.goto("/vendor/events")
  const card = rival.getByRole("article", { name })
  await expect(card.getByText(hidden)).toBeVisible()
  await expect(card.getByText(/₱/)).toHaveCount(0)
  const browse = JSON.parse(await get(rival, "/api/vendor/events")) as { events: Record<string, unknown>[] }
  const listed = browse.events.find((e) => e.slug === slug)
  expect(listed?.pricesHidden).toBe(true)
  expect(listed).not.toHaveProperty("feeRange")

  await rival.goto(`/events/${slug}`)
  await expect(rival.getByRole("heading", { level: 1, name })).toBeVisible()
  await expect(rival.getByRole("region", { name: "Summary" }).getByText(hidden)).toBeVisible()
  await expect(rival.getByRole("region", { name: /Slots and prices/ }).getByText(hidden)).toBeVisible()
  await expectNoPrices(rival, `/api/events/${slug}`)

  await rival.goto(`/vendor/events/${slug}/apply`)
  await expect(rival.getByRole("heading", { name: "Apply to sell" })).toBeVisible()
  const summary = rival.getByRole("complementary", { name: "Your application" })
  await expect(summary.getByText(hidden, { exact: true })).toBeVisible()
  await expect(summary.getByText(/You see it before you pay, and you can still release the slot then\./)).toBeVisible()
  // Lanang lets vendors choose: no slot is picked before the price can be seen.
  await expect(rival.getByText("Pick your preferred slot after you're approved, when you can see prices.")).toBeVisible()
  await expect(rival.getByRole("button", { name: /^B-06, / })).toHaveCount(0)
  await expectNoPrices(rival, `/api/vendor/events/${slug}/apply`)

  // 3. An approved vendor (Paper Bayani) still sees the prices.
  const approved = await signIn(browser, "vendor4@creavent.test")
  await approved.goto("/vendor/events")
  await expect(approved.getByRole("article", { name }).getByText("₱800 to ₱1,500")).toBeVisible()
  await approved.goto(`/events/${slug}`)
  await expect(approved.getByRole("region", { name: "Summary" }).getByText("₱800 to ₱1,500")).toBeVisible()
  await expect(approved.getByText(hidden)).toHaveCount(0)
  // Their application lists the slots with their prices, and takes their picks.
  const { applications } = JSON.parse(await get(approved, "/api/vendor/applications")) as { applications: { id: string; event: { slug: string } }[] }
  await approved.goto(`/vendor/applications/${applications.find((a) => a.event.slug === slug)?.id}`)
  await expect(approved.getByRole("region", { name: "Pick preferred slots" }).getByText("₱1,500").first()).toBeVisible()
  await approved.goto(`/events/${slug}`)
  const page = JSON.parse(await get(approved, `/api/events/${slug}`)) as { event: { pricesHidden: boolean; summary: { feeRange?: string } } }
  expect(page.event.pricesHidden).toBe(false)
  expect(page.event.summary.feeRange).toBe("₱800 to ₱1,500")
})
