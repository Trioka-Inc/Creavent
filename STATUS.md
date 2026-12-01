# Status

Updated: 2026-12-01. One row per piece of work. Update it in the same PR that changes the state.

| Piece | State | Next | Waiting on |
|---|---|---|---|
| Repo setup (CI attribution check, PR template, CONTRIBUTING, this file) | Merged (#1) | | |
| Spec (`docs/prototype/`) | Merged (#2). Open questions left in `04-build-plan-and-designs.md` §5 | | |
| Designs | Per phase, in `docs/prototype/designs/` | | |
| Build | Every phase B0 to B7 merged (#1 to #21) and live from `main` | | |
| B3b: the market's online page, booths, product sheet | Merged (#11) | | |
| B3c: shops-first browse (Shop today on `/`, the market page's shop cards and Items view with sticky chips, the booth cover; `docs/prototype/designs/b3c-shops-first-browse.md`) | Merged (#17). Design approved by the founders 2026-11-30 (#21) | | |
| B4: ordering (place an order, the vendor's answer, expiry, system cancels, alerts) | Merged (#13) | | Real phones for the alert sound, vibration and screen lock (04 §5 Q28) |
| B5: test payments with Maya Checkout's sandbox (Pay, Try again, paid, pay_by expiry, the extension, commission recorded) | Merged (#14). Shared public sandbox keys (founders, 2026-11-30) | | A person: one real sandbox payment through Maya's hosted page, and the first real webhook as the signature fixture (03 §10.6). The live run used a simulated payment through the same code path |
| B6: delivery booked by staff in Maxim (core only, Glenn 2026-11-30) | Merged (#16), review fixes (#18) | Deferred: GrabExpress sandbox, `maxim_business`, claims, edit, cancel and rebook, all orders, refunds, the end-of-day and retention jobs, evidence files, sound on the console | A person: one real test booking in Maxim settles the copy block order, phone format and comment length (04 §5 Q24, Q27) |
| B8: automatic delivery booking with a test courier (Glenn 2026-12-01: "Yes, with a test courier"). A paid order books itself and reaches delivered with nobody at Creavent touching it; a delivery the courier can't finish waits in Needs staff, where staff book it by hand in Maxim instead or close it as failed (`03-payments-and-delivery.md` §3.8, `docs/prototype/designs/b8-automatic-booking.md`) | PR open (`feat/automatic-booking`) | Review and merge. The live API then uses the test courier (the new default) | Founder approval of the design note (awaiting). Deferred: Resume, the GrabExpress webhook and wiring, claims, a dev-harness state for courier deliveries |
| B3a: consumer accounts, delivery addresses, venue pin | Merged (#6) | B3b (the market's online page) after products (B2) | Nothing: without a Google Maps key the map is MapLibre with OpenFreeMap tiles (D1) |
| Seed data cleanup (B0) | Merged (#3) | | |
| Windows test fix (integration tests start migrations on Windows) | Merged (#4) | | |
| B1: slot price privacy | Merged (#5) | | |
| Integration test timeout (30 seconds) | Merged (#8) | | |
| Row level security on every table in `public` (Supabase) | Merged (#19) | | |
| Demo seed (part of B7): sample photos (fictional) on 31 of the 32 live products, booth photos as shop avatars, named event covers, catalogs for 4 more shops, and the demo market taking orders for 7 days from each seed | Merged (#15) | Seed the deployed database (`docs/deploy-free.md` §5, step 10). Seed again before a demo more than 6 days later | |
| B7: demo day counts (core only, Glenn 2026-11-30): the daily view counter for H1 (`market_view_counts`), the admin counts page (`/admin/counts`: H1 to H5 and the delivery fee against the fare by distance), and the founders' script (`docs/prototype/demo-walkthrough.md`) | Merged (#20) and checked live | Deferred: charts, CSV export, date ranges, live refresh, shops with no orders in H2 | |
| Polish after B7: the staff delivery card after Send back then Close as failed, loading placeholders on the market and booth pages, Shop today streamed so a cold API delays it instead of dropping a market, daily caps on the view counts | PR open (`fix/polish-after-b7`) | Review and merge | Review |
| Follow-ups: tablet layouts, long names, seed data leftovers | Merged (#10) | | |
| Delivery: Maxim business channel | Not asked | Ask Maxim: business delivery service and MaximMerchant in Davao | Founders |
| Delivery: GrabExpress Davao access | Not asked | Ask Grab for Davao City production access | Founders |
| Payments | Test mode only | Live payments only after legal advice | Lawyer |
| Payment and delivery modules (B5 and B6 foundation): delivery fee, PayMongo test-mode client and webhook check, delivery providers | Merged (#9). The PayMongo client is replaced by Maya's in B5 | B6 wires the delivery providers | |
| D1: deploy on free plans with no card (Render free API with the jobs inside, Supabase, Vercel Hobby, Gmail through Vercel, MapLibre) | Merged (#12) and live (Vercel, Render, Supabase) | | |
