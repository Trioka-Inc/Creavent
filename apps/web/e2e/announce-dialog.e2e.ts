import { expect, test } from "@playwright/test"

// The Announce dialog on a phone, listing the slots still unpaid (flow 8): it
// fits the screen, with long names cut rather than pushing it wider. Layout,
// so jsdom can't check it. Runs against a running app and a seeded database
// (README): Lanang Holiday Flea is open to vendors with unpaid slots.

test.use({ viewport: { width: 375, height: 812 } })

const password = process.env.SEED_PASSWORD ?? ""

test("the Announce dialog fits a phone screen when it lists unpaid slots", async ({ page }) => {
  if (!password) throw new Error("Set SEED_PASSWORD in apps/api/.env and seed the database (README)")
  await page.goto("/login")
  // Retried until React has hydrated the form (slow on a dev server).
  await expect(async () => {
    await page.getByLabel("Email").fill("organizer@creavent.test")
    await page.getByLabel("Password", { exact: true }).fill(password)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 5_000 })
  }).toPass({ timeout: 90_000 })
  const events = await page.evaluate(async () => (await fetch("/api/organizer/events")).json())
  const event = (events as { upcoming: { id: string; slug: string }[] }).upcoming.find((e) => e.slug === "lanang-holiday-flea")
  if (!event) throw new Error("Lanang Holiday Flea isn't seeded")

  await page.goto(`/organizer/events/${event.id}`)
  await page.getByRole("button", { name: "Announce event" }).click()
  const dialog = page.getByRole("dialog", { name: "Announce Lanang Holiday Flea?" })
  await expect(dialog.getByText(/paid yet\./)).toBeVisible()

  // A fixed dialog's overflow doesn't widen the page, so measure the dialog itself.
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  // Each shop name reads in full: the status badge wraps below it rather than squeezing it.
  for (const shop of ["Habi Mindanao", "Bulak Studio", "Kape Kalinaw"]) {
    expect(await dialog.getByText(shop, { exact: true }).evaluate((el) => el.scrollWidth - el.clientWidth), shop).toBeLessThanOrEqual(0)
  }
  await dialog.getByRole("button", { name: "Not yet" }).click()
})
