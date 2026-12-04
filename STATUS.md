# Status

Updated: 2026-12-05. One row per piece of work. Update it in the same PR that changes the state.

The MVP phases and their progress are in `docs/development-plan.md` §10. This file tracks the event shop. It was built in the prototype repo, `Trioka-Inc/creavent-prototype`: a number like "proto #13" is a pull request there.

| Piece | State | Next | Waiting on |
|---|---|---|---|
| Event shop brought into this repo (prototype `main` at 2fcddbd plus `feat/automatic-booking`; the prototype's screenshots and handbook left out; its free-plan hosting left out, so the setup stays R2, Resend, the separate worker and `render.yaml`) | PR open (`feat/event-shop`) | Review and merge | Review. The differences from the event shop concept are open questions (`docs/open-questions.md`, Event shop) |
| Repo process (CI attribution check, PR template, CONTRIBUTING, this file) | Built in the prototype (proto #1), brought in with the event shop | | |
| Spec (`docs/event-shop/`) | Built in the prototype (proto #2). Open questions left in `04-build-plan-and-designs.md` §5 | | |
| Designs | Per phase, in `docs/event-shop/designs/`. The screenshots they name stayed in the prototype repo | | |
| B0: seed data cleanup | Built (proto #3) | | |
| B1: slot price privacy | Built (proto #5) | | |
| Slot prices after approval (changed 2026-12-02: slot prices on an approved vendor's application page, where vendors choose they pick there, prices on slot pick tiles, and on approved-only events the preferred slot is picked after approval) | PR open (`fix/slot-prices-after-approval`) | Review and merge | Review, and founder approval of the spec change |
| B2: vendor products | Built (proto #7) | | |
| B3a: shopper accounts, delivery addresses, venue pin | Built (proto #6) | | Nothing: without a Google Maps key the map is MapLibre with OpenFreeMap tiles (`docs/architecture.md` §8.1) |
| B3b: the market's online page, booths, product sheet | Built (proto #11) | | |
| B3c: shops-first browse (Shop today on `/`, the market page's shop cards and Items view with sticky chips, the booth cover; `docs/event-shop/designs/b3c-shops-first-browse.md`) | Built (proto #17). Design approved by the founders 2026-11-30 (proto #21) | | |
| B4: ordering (place an order, the vendor's answer, expiry, system cancels, alerts) | Built (proto #13) | | Real phones for the alert sound, vibration and screen lock (04 §5 Q28) |
| B5: test payments with Maya Checkout's sandbox (Pay, Try again, paid, pay_by expiry, the extension, commission recorded) | Built (proto #14). Shared public sandbox keys (founders, 2026-11-30) | | A person: one real sandbox payment through Maya's hosted page, and the first real webhook as the signature fixture (03 §10.6) |
| B6: delivery booked by staff in Maxim (core only, Glenn 2026-11-30) | Built (proto #16, #18) | Deferred: GrabExpress sandbox, `maxim_business`, claims, edit, cancel and rebook, all orders, refunds, the end-of-day and retention jobs, evidence files, sound on the console | A person: one real test booking in Maxim settles the copy block order, phone format and comment length (04 §5 Q24, Q27) |
| B7: demo day counts (core only, Glenn 2026-11-30): the daily view counter for H1 (`market_view_counts`), the admin counts page (`/admin/counts`), and the founders' script (`docs/event-shop/demo-walkthrough.md`) | Built (proto #20), polish (proto #22, #23) | Deferred: charts, CSV export, date ranges, live refresh, shops with no orders in H2 | |
| Demo seed (part of B7): sample photos (fictional) on 31 of the 32 live products, booth photos as shop avatars, named event covers, catalogs for 4 more shops, and the demo market taking orders for 7 days from each seed | Built (proto #15) | Seed again before a demo more than 6 days later | |
| B8: automatic delivery booking with a test courier (`03-payments-and-delivery.md` §3.8, `docs/event-shop/designs/b8-automatic-booking.md`) | Built on the prototype's `feat/automatic-booking`, brought in with the event shop | | Founder approval of the design note. Deferred: Resume, the GrabExpress webhook and wiring, claims, a dev-harness state for courier deliveries |
| Multi-booth basket: one basket across a market's booths, one payment and one delivery, refunds when a booth or the delivery fails, H6 (`docs/event-shop/05-multi-booth-basket.md`) | Built (M1 to M5) on `feat/multi-booth-basket` and merged 2026-12-03 with the pickup point still open. Browser tests brought up to date and one added for a basket across two booths (they run locally, not in CI) | Decide the pickup point (05 Q1). A collection desk would be a follow-up change. Phone screenshots (05 M4) were not added to the PR | Founders: the pickup point. An existing database needs `prisma migrate deploy` (a one-way migration) |
| Product form: Add and Edit start fresh on each visit; category asked only when a shop has more than one; compact one-screen layout with Save and add another; a menu on each product row to stop listing, list again or delete; a search on the products list (`02-flows-and-pages.md` P2) | PR open (`fix/product-form`) | Review and merge | Review, and founder approval of the spec change |
| Pilot deployment: web on Vercel, API and worker on Render, Supabase `creavent-pilot`, production R2 buckets; the API believes the visitor address only with `PROXY_SECRET`, and `AUTH_IP_LIMIT_MULTIPLIER` for shared networks (`docs/deployment.md`) | PR open (`feat/pilot-deploy`) | Review and merge, then the one-time setup | The domain |
| Database security: row level security on every table in `public`, nothing for Supabase's Data API roles, and the API and worker on their own `creavent_api` role (rows only, owner of the pg-boss schema); the nightly backup dumps only our schemas (`docs/deployment.md` §6) | PR open (`feat/db-rls-lockdown`) | Review and merge, release, then give the app its role (`docs/deployment.md` §6, Database roles) | A person: the role's password and the Render settings, by hand |
| Delivery: Maxim business channel | Not asked | Ask Maxim: business delivery service and MaximMerchant in Davao | Founders |
| Delivery: GrabExpress Davao access | Not asked | Ask Grab for Davao City production access | Founders |
| Payments | Test mode only | Live payments only after legal advice | Lawyer |
