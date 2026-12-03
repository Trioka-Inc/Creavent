# Creavent

Creavent is a web platform that brings vendor-based community events together in one place.

- **Organizers** plan and promote their events.
- **Vendors** find events and secure spots.
- **Attendees** discover where to go and who will be there.

## Focus

The MVP is built around flea markets and flea market organizers. The platform is described in general terms (events, organizers, vendors, attendees) so it can later grow to bazaars, pop-ups, and similar gatherings.

## Documentation

- [Project details](docs/project-details.md): description, scope, the features for each role, and the features to be implemented after the MVP.
- [Feature specification](docs/feature-specification.md): detailed MVP behavior, rules, notifications, out-of-scope items, and open questions.
- [User flows](docs/user-flows.md): the main path for each task, with the edge cases ordinary users are likely to hit.
- [Data model](docs/data-model.md): tables, statuses, rules the database enforces, and retention.
- [Sitemap](docs/sitemap.md): every page in the MVP, who can open it, and the navigation.
- [Legal](docs/legal.md): positions and questions for the legal review before real users' data is collected.
- [Open questions](docs/open-questions.md): unresolved questions to discuss in future sessions.
- [Revenue model](docs/revenue-model.md): MVP payment approach, all candidate revenue strategies, and open questions.
- [Architecture](docs/architecture.md): tech stack, code structure, auth, jobs, files, environments, backups, and testing.
- [Development plan](docs/development-plan.md): build phases and milestones, how each feature is built, the definition of done, and progress.
- [Deployment](docs/deployment.md): what `render.yaml` creates on Render, the one-time setup, migrations, and what is not covered yet.
- [Documentation checklist](docs/documentation-checklist.md): documents still needed before development and UI design.
- [Event shop](docs/event-shop/00-overview.md): shoppers ordering from booths during a market, test payments, delivery, and slot price privacy. Built in the prototype repo, its current state in [STATUS.md](STATUS.md).

## Status

Phase 1 (accounts and approval) is merged ([Trioka-Inc/Creavent#12](https://github.com/Trioka-Inc/Creavent/pull/12)): sign up and sign in, email verification and password reset, uploads, vendor and organizer onboarding, admin organizer approvals, and the account page. See [Development plan §10](docs/development-plan.md#10-progress).

Phase 2 (events) is merged ([Trioka-Inc/Creavent#15](https://github.com/Trioka-Inc/Creavent/pull/15)): event drafts and the setup tabs, opening an event to vendors, vendor browsing and the vendor view of the event page, and the organizer's event list.

Phase 3 (the core loop) is merged ([Trioka-Inc/Creavent#16](https://github.com/Trioka-Inc/Creavent/issues/16)): applying with documents and preferred slots, reviewing applications, assigning slots (several per vendor when the organizer allows it, and set-aside slots for the organizer's own booth or sponsors), the vendor's application pages, proof of payment and its review, releasing and removing, both dashboards, and an end-to-end test of the main path.

Phase 4 (public discovery) is built on `feat/phase-4-public-discovery`: announcing and canceling events with the vendor emails, the hourly job that completes ended events, the public event page, the event listing with search, filters, and a calendar, the organizer and vendor pages, and the approved, terms, privacy, and support pages. Public pages are cached by the web app and refreshed by the API when they change, which needs `REVALIDATE_SECRET` set to the same value in `apps/api/.env` and `apps/web/.env` (see each `.env.example`).

The event shop (built in the prototype repo, `Trioka-Inc/creavent-prototype`, phases B1 to B8) is built on `feat/event-shop`: slot price privacy, vendor products, delivery addresses and the venue pin, the market's online page, ordering from a booth, test payments with Maya Checkout's sandbox, delivery booked by staff in Maxim or by the test courier, and the counts page. See [docs/event-shop](docs/event-shop/00-overview.md) and [STATUS.md](STATUS.md).

## Development

Requirements: Node 24, pnpm 9, Docker (for local Postgres).

```
apps/web         Next.js (App Router), Tailwind v4, shadcn/ui (Radix)
apps/api         NestJS with Prisma, Better Auth, and pg-boss (the API and the worker)
packages/shared  Zod schemas and types shared by web and api
```

First run:

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm db:up
pnpm --filter @creavent/api exec prisma migrate dev
pnpm dev
```

In another terminal, the worker sends queued emails (after `pnpm dev` has built the API):

```bash
pnpm --filter @creavent/api dev:worker
```

Without a Resend key, set `EMAIL_DRIVER=log` in `apps/api/.env` and the worker prints each email, links included. Uploads need the R2 settings in `apps/api/.env.example`. Google sign-in shows only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.

Seed accounts for every Phase 1 screen, all with `SEED_PASSWORD` from `apps/api/.env`: `admin@creavent.test` (admin), `vendor@creavent.test` (vendor), `organizer@creavent.test` (approved organizer), and `pending@`, `pending2@`, `rejected@`, `later@creavent.test` (organizers in the other approval states). For Phase 2, `organizer@` has a draft missing its payment details and two events open to vendors (one with applications closed), and `pending@` has a ready draft that waits for approval. Every seeded event has a demo cover photo, every organizer a logo, and every vendor an avatar (the images in `apps/api/prisma/seed-images`, handed out in turn), which the seed uploads to the R2 public bucket when the R2 settings are in `apps/api/.env` (without them it seeds no pictures). For Phase 3, `vendor2@` to `vendor8@creavent.test` have applications to Lanang Holiday Flea in each state: submitted, withdrawn, approved with no slot (asking for 2 slots), declined, two slots with payment waiting, a reserved slot, an overdue payment, and a removal without permission to apply again. Lanang Holiday Flea allows 2 slots per vendor and has A-16 set aside. `vendor@` has none there, so the Apply page can be tried by hand. Seeded applications and proofs have no files. For Phase 4, dates count from the day you seed: `organizer@` has Matina Night Flea (announced, this Saturday, 4 vendors confirmed and 1 unpaid), Matina Night Flea, October (completed), and Toril Night Market (canceled before it was announced); `organizer2@creavent.test` (Tiangge Davao) has announced events on Sunday, next weekend (a 3-day bazaar), and in 3 weeks (a pop-up), and Kadayawan Rain Market (canceled after it was announced). Lola's Ukay (`vendor@`) has sold at the October market and is next at Matina Night Flea. Seeding again leaves existing accounts and events as they are, except that an event, organizer, or vendor without a picture gets one.

The seed also fills the platform so it looks lived in: `organizer3@` to `organizer6@creavent.test` (Davao Makers Collective, Digos Night Bazaar, Tagum Weekend Market, Buhangin Green Market) each with a completed past market, an announced one in the next three weeks, and some with an open or draft event; `pending3@` and `pending4@` wait for review, `rejected2@` is rejected, and `suspended@` (Baratilyo Markets) is suspended with an event the admin hid. `vendor10@` to `vendor31@` are 22 more shops across every category, each with a profile and a sold-at history, and `vendor32@` is suspended. Open events have submitted, approved, declined and withdrawn applications, and Digos Rainy Night Market is canceled after announcing (paid vendors are archived, one slot was released and one vendor removed). Seeded payments are pending or approved, never waiting for review, because that needs a proof image and seeded rows have no files.

The event shop adds, for running it:
- **Map pins** (addresses and the venue) use the Google Maps JavaScript API when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set in `apps/web/.env` (Google needs billing). Without it, in development and production, the map is MapLibre GL JS with OpenFreeMap tiles: tap the map or drag the pin (arrow keys move the focused pin). Place search then goes through the API to LocationIQ when `LOCATIONIQ_KEY` is set in `apps/api/.env`; without it there is no search box.
- **Barangays** come from `apps/api/data/barangays.geojson` (Davao City, PSGC boundaries; source, licence and how to rebuild it in `apps/api/data/README.md`).
- **Seed:** `consumer@creavent.test` (Rina Villanueva) shops with no role and has a Home (default) and an Office address; `consumer2@creavent.test` has no phone and no address. Three of `organizer@`'s events have venue pins; Matina Night Flea, January has none. Without the R2 settings the seed still runs, with no demo pictures.

For the event shop's slot price privacy (F1, `docs/event-shop/01-data-and-api.md` §4), Lanang Holiday Flea shows slot prices to approved vendors only: `vendor2@` (submitted), `vendor3@` (withdrawn), `vendor5@` (declined), `vendor@` (no application) and `organizer2@` (an organizer who also has a vendor role and a shop, Tiangge Finds) see "Price shared after approval", while `vendor4@` (approved) sees the prices. Matina Night Flea shows them to all vendors. Other events the seed creates get the default for new events, approved vendors only. A database seeded before the event shop keeps its events on all vendors, as the migration sets them.

For the event shop's products (B2), Lola's Ukay, Kalye Kicks, Habi Mindanao and Paper Bayani have catalogs (at Lola's Ukay one product is sold out today, one not listed, one deleted), and `vendor33@creavent.test` (Kape Dabaw) sells Food and drinks only, so its products show "Buy at the booth". The demo seed (B7) adds catalogs for Tahi-Tahi PH, Thrift Kingdom, Tanim Plant Co. and Tiangge Finds, and gives every live product a photo except Habi Mindanao's T'nalak table runner (sample photos, fictional, in `apps/api/prisma/seed-images/products`). The nine shops with a booth photo there (`shops/`) use it as their avatar, and eight events have a named cover (`covers/`). A named photo replaces only a picture an earlier seed gave, never one a person uploaded. Every product screen in each data state (demo, worst case, empty, one, 100 products) is at http://localhost:3100/dev/products, which isn't served in production.

For the event shop's ordering (B4), Kalachuchi Weekday Market is a live market: its dates move with every seed, so it takes orders every day from 6 AM to 10:30 PM Manila (`ORDER_CUTOFF_MINUTES` 60). Lola's Ukay, Kalye Kicks, Habi Mindanao, Paper Bayani, Tahi-Tahi PH, Thrift Kingdom, Tanim Plant Co. and Tiangge Finds take orders there; Kape Dabaw doesn't. The market runs from the day you seed to 6 days later (7 days is the longest an event can run), so seed again before a demo that is later than that. `consumer@` has orders there in every state B4 builds (placed, accepted, declined with and without a note, expired, and canceled by the customer, the vendor and the system), and each seed adds a fresh placed order when the last one expired. Log in as `vendor@` (Lola's Ukay) and open Orders to answer one. The worker expires unanswered orders every minute. Every ordering screen in each data state (demo, worst case, empty, and the alert, offline and order states) is at http://localhost:3100/dev/orders.

The B4 milestone test runs on its own with `pnpm --filter @creavent/web exec playwright test ordering`. Put `ORDER_ACCEPT_MINUTES=1` in `apps/api/.env` before starting `pnpm dev` and the worker (turbo doesn't pass shell variables to the dev tasks), so its unanswered order expires within about 2 minutes. Seed once, and run it during the market's hours (it fails after 10:30 PM Manila).

For the event shop's payments (B5), Maya Checkout runs in its sandbox only (`docs/event-shop/03-payments-and-delivery.md` §2). Put Maya's shared Sandbox Party 2 keys from https://developers.maya.ph/reference/sandbox-credentials-and-cards in `MAYA_PUBLIC_KEY` and `MAYA_SECRET_KEY` in `apps/api/.env` (without them the app starts and Pay answers 503). Test cards and the Maya Wallet test account are in 03 §2.6; the hosted page has a reCAPTCHA, so real payments are tried by hand only. The API and worker refuse to start unless `PAYMENTS_MODE=test` and the Maya host is the sandbox's. The seed adds a paid order and one not paid in time to `consumer@`'s orders, and the dev harness has every payment state (`/dev/orders?view=order&state=accepted`, `last-minute`, `extended`, `checking`, `confirming`, `failed`, `paid`, `payment_expired`).

The B5 milestone test (`e2e/payment.e2e.ts`) uses a fake Maya it starts on port 4015, so it needs the API and the worker started with `MAYA_API_BASE=http://127.0.0.1:4015`, `ORDER_PAY_MINUTES=2` and `ORDER_CUTOFF_MINUTES=0` (loopback is the only host the guard allows besides Maya's sandbox). Run the built API and worker (`pnpm --filter @creavent/api build`, then `node --env-file=.env dist/main.js` and `dist/worker.js` in `apps/api`), seed once, then `pnpm --filter @creavent/web exec playwright test payment`. It opens the live market's hours to the whole day in the local database, so it runs at any hour, and takes about 6 minutes (the unpaid order waits for `pay_by` and its 2-minute grace).

For the event shop's delivery by hand (B6, core only, with `DELIVERY_PROVIDER=staff_maxim`), a paid order becomes a `staff_maxim` delivery that waits in the staff console, `/admin/deliveries` (Deliveries in the admin menu, `admin@creavent.test`). Staff open it, copy the numbered blocks into the Maxim app by hand, then enter the booking reference and fare, the rider, and mark it picked up and delivered; the consumer's order page shows each step and the rider card, and the order ends completed. The seed's paid order is already waiting there. Every staff screen in each data state (demo, worst case, empty, and each delivery state) is at http://localhost:3100/dev/deliveries, and the consumer's and vendor's delivery states are in `/dev/orders` (`state=rider_assigned`, `picked_up`, `delivery_problem`, `completed`, `not_delivered`). No new environment variable.

The B6 milestone test (`e2e/delivery.e2e.ts`) runs like B5's: the built API started with `MAYA_API_BASE=http://127.0.0.1:4015`, `ORDER_CUTOFF_MINUTES=0` and `DELIVERY_PROVIDER=staff_maxim`, the web app, a seeded database, then `pnpm --filter @creavent/web exec playwright test delivery`. It takes about a minute. `FAKE_MAYA_PORT` moves its fake Maya to another port. It signs in three times, so wait 5 minutes between runs (or restart the API), and it books a new Maxim reference each run, since one reference can't be on two deliveries.

For automatic delivery (B8, `docs/event-shop/03-payments-and-delivery.md` §3.8), the default `DELIVERY_PROVIDER` is `test_courier`: a paid order books itself at once with an invented courier, and the worker's every-minute `refresh-deliveries` job moves it to rider assigned (Test Rider, `TEST 001`, a number that rings no one), picked up and delivered, one step every `TEST_COURIER_STEP_SECONDS` (60), so nobody at Creavent touches it. The worker must run. The words `no rider` in the delivery address's Notes for the rider make the test courier find no rider: the delivery then waits in the console's Needs staff with that reason, and **Book it by hand instead** turns it into a `staff_maxim` delivery with the copy blocks. Courier deliveries in progress are in the console's In progress tab. The test courier runs in test mode only. `DELIVERY_PROVIDER=staff_maxim` brings back booking every delivery by hand.

The B8 milestone test (`e2e/automatic-delivery.e2e.ts`) runs like B6's, with `DELIVERY_PROVIDER` unset (or `test_courier`) and `TEST_COURIER_STEP_SECONDS=90` (the refresh runs once a minute, so a shorter step can skip a state on the page), then `pnpm --filter @creavent/web exec playwright test automatic-delivery`. It takes about 8 minutes and signs in three times.

The multi-booth basket's test (`e2e/multi-booth.e2e.ts`, `docs/event-shop/05-multi-booth-basket.md`) runs like B6's (`DELIVERY_PROVIDER=staff_maxim`), then `pnpm --filter @creavent/web exec playwright test multi-booth`. It orders from two booths, pays once, has one booth fail to hand over and records its refund. It takes about a minute and signs in four times.

A shopper can place 10 orders an hour, so running the order tests one after another can end in "You placed a lot of orders in the last hour": wait, or start from `pnpm db:reset`. On a database just reset, run `delivery` before `counts`: the counts page shows its delivery numbers only once a delivery has been booked.

To receive Maya's webhooks on a deployed environment, register its URL once: `pnpm --filter @creavent/api maya:webhooks register https://<web host>/api/webhooks/maya`. It never deletes or replaces another user's webhook on the shared keys.

For the market's online page (B3b), `/events/kalachuchi-weekday-market/shop` shows Kalachuchi Weekday Market, which the seed keeps running from today to 6 days from now (its dates move on every run). Lola's Ukay, Kalye Kicks, Habi Mindanao, Paper Bayani and Kape Dabaw (food only, "Buy at the booth") have booths K-01 to K-05, and Tahi-Tahi PH, Thrift Kingdom, Tanim Plant Co. and Tiangge Finds K-06 to K-09. Matina Night Flea's online page shows the four catalogs too. Every market screen in each data state (demo, worst case, 80 vendors, one vendor, no products, canceled) is at http://localhost:3100/dev/market. For shops-first browse (B3c), the home page shows Shop today for markets with an online shop that run today; the same page has the market's Items view and Shop today (the `items` and `home` views).

```bash
pnpm db:seed
```

To start over with an empty local database (every account and upload record is deleted), then the seed:

```bash
pnpm db:reset
```

`db:reset` refuses to run unless `DATABASE_URL` points at this machine. Files already uploaded to R2 stay in the buckets.

If another Postgres already uses port 5432, put `POSTGRES_PORT=5435` in a `.env` at the repo root and use that port in `DATABASE_URL`.

The web app runs on http://localhost:3100 and forwards `/api/*` to the API on port 3001 ([Architecture §4.3](docs/architecture.md#43-sessions)).

`pnpm dev` starts the web app on port 3100 (fixed, so it never drifts onto the API's port), the API on 3001, and the shared package in watch mode. Keep `WEB_URL=http://localhost:3100` in `apps/api/.env`: the API only accepts sign-ins from that address and puts it in email links. If the API fails with `EADDRINUSE`, another dev server still holds 3001 or 3100. Stop it (`lsof -i :3001` shows which), then run `pnpm dev` again.

Other commands: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.

The end-to-end test of the main path (sign up, onboard, approve, open an event, apply, assign, pay, confirm) runs locally against a running app and the R2 dev buckets, not in CI. Start `pnpm dev`, seed once, then:

```bash
pnpm --filter @creavent/web exec playwright test
```

It reads `apps/api/.env` for `WEB_URL`, `DATABASE_URL`, and `SEED_PASSWORD`, and `E2E_BASE_URL` overrides the address. `e2e/vendor-products.e2e.ts` (the event shop's B2 milestone, at phone width) signs in as the seeded `vendor2@creavent.test`, soft-deletes its live products first, and needs no R2 buckets. Each run signs up two new accounts. The API allows 10 sign-ups an hour from one address, kept in memory, so restart the API if a run says "Too many signups from here".

The event shop's slot price privacy test (B1) runs on its own with `pnpm --filter @creavent/web exec playwright test slot-price-privacy`. It uses the seed accounts at a 375 px width and uploads nothing itself, but it needs a seeded database, and `pnpm db:seed` needs the R2 settings in `apps/api/.env`: it uploads the demo pictures and stops before writing anything when they are missing. It signs in three times, and the API takes 5 sign-ins from one address and resets the count only after 5 minutes with no sign-in from it, so wait 5 minutes between runs or restart the API.

### Design system

- **Tokens** live in `apps/web/src/styles/tokens.css`, taken from the mockup's `creavent.css` and the [Design brief](docs/design-brief.md). Tailwind's default colors, type sizes, radii, shadows, and breakpoints are turned off, so only Creavent tokens work: `bg-surface`, `text-ink`, `text-h2`, `rounded-lg`, `shadow-sm`, and one breakpoint, `md` (760 px).
- **Components** live in `apps/web/src/components/ui`. Shadcn components are restyled to the tokens. Creavent-only pieces (logo, date stamp, badge, approved mark, slot tile, steps, chip, choice card) are written by hand.
- **Showcase:** http://localhost:3100/dev/ui shows every token and component. It is not served in production.
- **Icons:** Phosphor, regular weight. Import from `@phosphor-icons/react/dist/ssr` in server components and from `@phosphor-icons/react` in client components.
- **Adding a shadcn component:** `pnpm dlx shadcn@latest add <name>` inside `apps/web`, then replace shadcn's color names (`bg-primary`, `text-muted-foreground`, `ring-ring`) with Creavent tokens. Those names don't exist here, so unconverted classes do nothing.
