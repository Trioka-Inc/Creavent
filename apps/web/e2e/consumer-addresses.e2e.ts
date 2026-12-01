import { expect, test, type Browser, type Page } from "@playwright/test"
import pg from "pg"

// Prototype B3a's milestone (docs/prototype/04-build-plan-and-designs.md §2,
// 02-flows-and-pages.md §1.1 and P4), on a 375 px phone: a new user signs up
// with Shop, skips role onboarding, adds a mobile number and two delivery
// addresses by placing and confirming a pin, sees the barangay from the pin,
// and moves the default. Then the seeded organizer sets a venue pin on a new
// draft. With no Google Maps key the map is MapLibre, and the pin comes from
// an emulated phone location through Use my location, so it lands exactly.

test.use({ viewport: { width: 375, height: 812 } })

const run = Date.now().toString(36)
const password = "e2e-password-123"
const shopper = { name: "Shay Shopper", email: `e2e-shop-${run}@creavent.test` }

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })

test.beforeAll(async () => {
  await db.connect()
})

test.afterAll(async () => {
  await db.end()
})

// The verification link from the outbox, as the email would carry it.
async function verificationLink(email: string) {
  for (let i = 0; i < 20; i++) {
    const { rows } = await db.query<{ url: string }>(
      "SELECT payload->>'url' AS url FROM email_notifications WHERE to_email = $1 AND type = 'email_verification' ORDER BY created_at DESC LIMIT 1",
      [email]
    )
    if (rows[0]) return rows[0].url
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`No verification email for ${email}`)
}

async function signIn(browser: Browser, email: string, pass: string) {
  const page = await browser.newPage()
  await page.goto("/login")
  // Retried until React has hydrated the form (slow on a dev server).
  await expect(async () => {
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(pass)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  return page
}

// Places the pin with Use my location at an emulated phone location, checks
// the barangay worked out from it, and confirms it.
async function placePin(page: Page, latitude: string, longitude: string, barangay: string, confirm: string) {
  await page.context().grantPermissions(["geolocation"])
  await page.context().setGeolocation({ latitude: Number(latitude), longitude: Number(longitude), accuracy: 5 })
  await page.getByRole("button", { name: "Use my location" }).click()
  await expect(page.getByRole("status").getByText(barangay)).toBeVisible()
  await page.getByRole("button", { name: confirm }).click()
  await expect(page.getByText("Pin confirmed")).toBeVisible()
}

async function addAddress(page: Page, address: { label: string; line: string; landmark: string; latitude: string; longitude: string; barangay: string }) {
  await page.getByRole("link", { name: "Add an address" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Add an address" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Save address" })).toBeDisabled()
  await placePin(page, address.latitude, address.longitude, address.barangay, "This is my door")
  await page.getByLabel(/Label/).fill(address.label)
  await page.getByLabel("House, street and building").fill(address.line)
  await page.getByLabel("Landmark").fill(address.landmark)
  await page.getByRole("button", { name: "Save address" }).click()
  await page.waitForURL(/\/account#addresses$/)
  await expect(page.getByRole("listitem", { name: address.label })).toBeVisible()
}

test("a shopper signs up, adds a phone and pinned addresses, and an organizer pins the venue", async ({ page, browser }) => {
  // Shop is the default choice, and the email link brings the shopper back to `next`.
  await page.goto("/signup?for=shop&next=%2Faccount")
  await expect(async () => {
    await expect(page.getByRole("radio", { name: "Shop" })).toBeChecked({ timeout: 1_000 })
    const box = page.getByRole("checkbox", { name: /I'm 18 or older/ })
    await box.click({ position: { x: 4, y: 4 }, timeout: 2_000 })
    await expect(box).toHaveAttribute("aria-checked", "true", { timeout: 1_000 })
  }).toPass({ timeout: 90_000 })
  await page.getByLabel("Full name").fill(shopper.name)
  await page.getByLabel("Email").fill(shopper.email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  const terms = page.getByRole("checkbox", { name: /I agree to the Terms of use and Privacy notice/ })
  await terms.focus()
  await page.keyboard.press("Space")
  await expect(terms).toHaveAttribute("aria-checked", "true")
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByText(shopper.email)).toBeVisible()

  await page.goto(await verificationLink(shopper.email))
  await page.waitForURL(/\/account$/)
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible()
  const { rows: roles } = await db.query("SELECT 1 FROM user_roles r JOIN users u ON u.id = r.user_id WHERE u.email = $1", [shopper.email])
  expect(roles).toHaveLength(0)

  // The account's mobile number.
  await page.getByLabel("Mobile number").fill("9000000777")
  await page.getByRole("button", { name: "Save details" }).click()
  await expect(page.getByText("Details saved")).toBeVisible()

  // No addresses yet, then two, the first one the default.
  await expect(page.getByText("No delivery addresses yet.")).toBeVisible()
  await addAddress(page, { label: "Home", line: "12 Example St", landmark: "Beside the green gate", latitude: "7.06", longitude: "125.59", barangay: "Barangay Matina Crossing, Davao City" })
  await expect(page.getByRole("listitem", { name: "Home" }).getByText("Default", { exact: true })).toBeVisible()
  await expect(page.getByRole("listitem", { name: "Home" }).getByText("Barangay Matina Crossing, Davao City")).toBeVisible()
  await addAddress(page, { label: "Office", line: "3F Example Building", landmark: "Across the blue bakery", latitude: "7.11", longitude: "125.62", barangay: "Barangay Buhangin, Davao City" })
  await expect(page.getByRole("listitem", { name: "Office" }).getByText("Default", { exact: true })).toHaveCount(0)

  await page.getByRole("button", { name: "Make Office the default" }).click()
  await expect(page.getByRole("listitem", { name: "Office" }).getByText("Default", { exact: true })).toBeVisible()
  await expect(page.getByRole("listitem", { name: "Home" }).getByText("Default", { exact: true })).toHaveCount(0)

  const { rows: saved } = await db.query(
    "SELECT label, barangay, barangay_psgc_code, plus_code, pin_source, is_default FROM delivery_addresses a JOIN users u ON u.id = a.user_id WHERE u.email = $1 ORDER BY label",
    [shopper.email]
  )
  expect(saved).toEqual([
    { label: "Home", barangay: "Matina Crossing", barangay_psgc_code: "1130700075", plus_code: "6QV73H6R+22", pin_source: "gps", is_default: false },
    { label: "Office", barangay: "Buhangin", barangay_psgc_code: "1130700021", plus_code: "6QV74J6C+22", pin_source: "gps", is_default: true },
  ])
  await page.screenshot({ path: "../../docs/evidence/proto-3a/e2e-account-addresses-375.png", fullPage: true })

  // The organizer sets the venue pin of a new draft on its Details tab.
  const organizer = await signIn(browser, "organizer@creavent.test", process.env.SEED_PASSWORD!)
  await organizer.setViewportSize({ width: 375, height: 812 })
  const draftId = await organizer.evaluate(async (name) => {
    const types = await (await fetch("/api/event-types")).json()
    const res = await fetch("/api/organizer/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, eventTypeId: types.eventTypes[0].id }),
    })
    return (await res.json()).id as string
  }, `E2E Venue Pin ${run}`)
  await organizer.goto(`/organizer/events/${draftId}`)
  const panel = organizer.getByRole("region", { name: "Venue map pin" })
  await expect(panel.getByText("No pin yet. Online ordering at this event needs it.")).toBeVisible({ timeout: 60_000 })
  await panel.getByRole("button", { name: "Set the venue pin" }).click()
  await placePin(organizer, "7.07", "125.61", "Barangay 4-A, Davao City", "This is the venue")
  await organizer.getByLabel(/Landmark/).fill("Beside the covered court's main gate")
  await organizer.getByRole("button", { name: "Save venue pin" }).click()
  await expect(panel.getByText("6QV73JC6+22")).toBeVisible()
  await expect(panel.getByText("Beside the covered court's main gate")).toBeVisible()

  const { rows: venue } = await db.query("SELECT latitude::text, longitude::text, barangay, barangay_psgc_code, plus_code FROM events WHERE id = $1", [draftId])
  expect(venue).toEqual([{ latitude: "7.070000", longitude: "125.610000", barangay: "Barangay 4-A", barangay_psgc_code: "1130700137", plus_code: "6QV73JC6+22" }])
  await panel.screenshot({ path: "../../docs/evidence/proto-3a/e2e-venue-pin-375.png" })
})
