# Plan: hide the event shop for the beta

Decided 2026-12-06, to build in the next session. What is hidden and why is in `beta-hidden-features.md`; this file is how to build it. One branch from `staging` (`feat/beta-shop-switch`), one PR, released to `main` before beta marketing starts.

Follow `CLAUDE.md`: test first, mobile first, no em-dashes, no AI attribution.

## Decisions

1. One switch, `EVENT_SHOP_ENABLED`, read by the API, the worker and the website. Off in production, on in staging and local development. Controlled only from the Render and Vercel dashboards, no admin button.
2. Hide items 1 to 16 of `beta-hidden-features.md` when it is off, including the vendor Products page and the public Products list.
3. The vendor page's photos become "A look at the shop", the first section under the shop details. Onboarding and profile edit call the upload the same and ask for products, booth and event photos.
4. The terms and privacy notice say online orders and delivery are coming soon.
5. No seeded demo data in production (confirm, step 6).

## Steps

1. **The switch in the API.** Add `eventShopEnabled` to `apps/api/src/config.ts` (from `EVENT_SHOP_ENABLED`, `true` only for the exact value `true`, so a missing value means off), with a test in `config.spec.ts`. Add it to `.env.example` as `true` for local work.
   - Verify: config test for missing, `true` and `false`.
2. **API answers when off.** The shop's endpoints answer 404: market shop and ordering (`/api/events/:slug/market`, `/ordering`), placing and listing orders, payments and the Maya webhook's order handling, vendor orders, vendor products and `PUT /api/vendor/ordering`, the organizer's ordering switch, addresses, admin deliveries, refunds and counts. Public data says there's no shop: the listing's and event page's `shopOnline` is false, and the vendor page's `catalog` is empty. One guard for the shop's controllers is simplest; check that the public pages need no separate check once these answer false and empty.
   - Verify: integration tests with the switch off for each group (404, `shopOnline` false, empty catalog), and the existing tests running with it on.
3. **The website reads the same switch.** A server-side `EVENT_SHOP_ENABLED` on Vercel (not `NEXT_PUBLIC_`, so changing it needs no code change), read in server components and handed to the client parts that need it (nav, account menu, dashboards). Shop routes call `notFound()` when off.
   - Hide: Shop today (1), the market shop routes (5), Your orders and `/orders` (7), Delivery addresses and `/account/addresses` (8), vendor Orders and Products in the nav, their pages, the dashboard's "Add a product" and the profile's phone link (9, 10), the organizer's Online ordering panel and the venue pin's ordering note (12, 13), admin Deliveries, Refunds and Counts in the nav and the overview's count (14 to 16). Items 2, 3, 4 and 6 follow from step 2's data.
   - Verify: component tests with the switch off and on for the nav, the account menu, the account page, the vendor dashboard, the event setup and the admin overview. Check the sitemap lists no shop route.
4. **For vendors page (11).** Reword the online shop card to "coming soon".
5. **Vendor page photos.** In `components/public/vendor-page.tsx`, rename "From the stall" to "A look at the shop" and move it to right after the shop details (before "Where they've sold"). In `onboarding/vendor-steps.tsx` and `profile/vendor-profile-edit.tsx`, rename "Product photos" and reword the intro to ask for products, booth and event photos. Update the alt text ("Product photo 1").
   - Verify: tests for the heading, its order on the page, and the upload labels. Check at 375px, then desktop.
6. **Legal text (17, 18).** In `components/public/legal-content.tsx`, replace the online orders, delivery and Vendor Terms sections with a short coming-soon note, and trim the privacy items on addresses, the courier and the basket. Decide with the founders whether this needs a new terms version date (`docs/legal.md`): a new date makes every user accept again. Check that `feat/legal-terms-privacy` is merged first, since it wrote this text.
7. **Production checks (by a person).**
   - Set `EVENT_SHOP_ENABLED=false` (or leave it unset) on Render (API and worker) and Vercel production, and `true` on staging.
   - Confirm production has no demo data: a read-only look for the seed's accounts (`organizer@`, `vendor@` and the other seed emails) and the demo market.
8. **Docs.** Update `STATUS.md` (a row for the beta switch), `docs/deployment.md` (the new setting), and `beta-hidden-features.md` if anything changed while building.

## Done when

- With the switch off, at 375px and on desktop, no page shows Shop online, a basket, orders, delivery addresses, products pages, ordering switches or the admin delivery pages, and their addresses answer page not found.
- With it on, staging behaves as today (all existing tests pass).
- The vendor page shows "A look at the shop" first under the shop details.
- The terms and privacy notice describe the shop as coming soon.
- Production runs with the switch off and has no demo data.
