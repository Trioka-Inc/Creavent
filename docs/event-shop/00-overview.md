# Event shop: overview and decisions

**Status:** approved for the build (Glenn, 2026-11-29). Order of work: the build phases in `04`, with the UI designed in code in each phase (no separate mockup step; see §2).

Last updated: 2026-12-01

The event shop was built in a prototype repo (`Trioka-Inc/creavent-prototype`), which started as an exact copy of Creavent at `b4ace78` (Phases 0 to 6), and was brought into Creavent on 2026-12-01 (`feat/event-shop`). Its free-plan hosting stayed in the prototype: Creavent keeps R2, Resend, the separate worker and `render.yaml`. These files still say "the prototype" for the event shop. Everything in `docs/` outside `docs/event-shop/` still applies, unless a file in `docs/event-shop/` changes it. Where the build differs from the event shop concept, the open questions are in [Open questions](../open-questions.md#event-shop).

## 1. Why this prototype exists

Flea and pop-up markets run for a few days at venues such as Tio Noning's in Davao. Organizers divide the venue into slots and rent them to small businesses. Those businesses earn only by standing out during that short window, and many don't break even.

The prototype tests one direction for Creavent: **bring consumers in, and let them buy from booths during the market, with delivery.** Alongside that, it closes a gap organizers care about: **keeping slot prices away from rival organizers.**

What we want to learn. The prototype runs on seed and test data. A real pilot waits for the legal review (`docs/legal.md` §1).

| # | Hypothesis | How we judge it |
|---|---|---|
| H1 | Consumers browse a market online before and during it | Visits to the market's online page per event, and products viewed |
| H2 | Consumers order from booths during the market | Orders per vendor per event, and average order value |
| H3 | Vendors answer orders in time from their booth | Acceptance rate, time to answer, share of orders that expire |
| H4 | Delivery can be booked reliably | Share booked without staff help, time from payment to a rider being assigned, share of failed deliveries |
| H5 | Organizers want slot prices kept private | Share of events using `approved_vendors` |

## 2. Decisions

| Date | Decision | Who |
|---|---|---|
| 2026-11-29 | One monorepo, copied from Creavent with fresh history. Creavent's stack, trunk-based, squash merges, GitHub CI, the PR author merges when CI is green | Founders (Glenn) |
| 2026-11-29 | No AI attribution anywhere: commits, PRs, docs, code | Founders (Glenn) |
| 2026-11-29 | Consumers can order **during the market only**. Pickup is the vendor's booth at the venue | Glenn |
| 2026-11-29 | **Non-food goods first.** Products in the "Food and drinks" category can't be ordered | Glenn |
| 2026-11-29 | **Accept first, then pay.** The vendor accepts or declines before the consumer pays. Payments are in **test mode only** | Glenn |
| 2026-11-29 | Delivery goes through Maxim. There is no Maxim API, so our staff book it ("staff_maxim"). GrabExpress is built in sandbox as the API fallback | Glenn |
| 2026-11-29 | The in-house web worker ("maxim_web") is **on hold**. Maxim's PH terms forbid using the website "in any other way not expressly provided", the customer terms are "addressed to any natural person", and taximaxim.com's robots.txt blocks AI agents. Instead, ask Maxim about its business delivery service (delivery.taximaxim.com, "arrange deliveries on their behalf") and MaximMerchant ("maxim_business"). The prototype keeps a slot for it in the provider interface | Feasibility check (Troika research §5.8) |
| 2026-11-29 | Designs come before building (replaced the same day by the next row: the UI is designed in code) | Glenn |
| 2026-11-29 | **Build approved.** The UI is designed in code, phone and tablet first and fully responsive, using Emil Kowalski's skills (`emil-design-eng` for polish, **`break-ui` on every screen**, `review-animations` before merge) and UI UX Pro Max. There is no separate mockup step. Each PR shows phone screenshots | Glenn |
| 2026-11-29 | The vendor has **5 minutes** to answer an order. The consumer's payment time follows researched best practice (Q3) | Glenn |
| 2026-11-29 | **Accept is one tap.** The vendor's phone then shows a **full-screen confirmation** with a 10-second Undo, like a food-delivery partner app's confirm-order screen. A new order also arrives as a full-screen alert while the vendor is on any vendor page | Glenn |
| 2026-11-29 | The vendor sees the consumer's first name, barangay, city **and phone number**, for problems with the order | Glenn |
| 2026-11-29 | Delivery area: Davao City only | Glenn |
| 2026-11-29 | Open questions in `04` §5 that Glenn didn't answer use their proposed answers until a founder changes them | Glenn |
| 2026-11-29 | **Payments use Maya Checkout in its sandbox, not PayMongo** ("dont use paymongo make use of this: https://developers.maya.ph"). Maya's published shared sandbox keys (Sandbox Party 2), so asking Maya is the main way we learn a result and webhooks are a bonus. Private keys are a founder decision (03 §13) | Glenn |
| 2026-12-01 | **Delivery books itself, with a test courier** ("Yes, with a test courier"). Staff booking a Maxim ride by hand for every order "isnt true in terms of the expected output this should be automated ... so the pipeline is seamless". A paid order books and moves to delivered with nobody at Creavent touching it; staff handle only what needs a person, and book those by hand in Maxim. `test_courier` plays the courier until a real one (Maxim business, GrabExpress) plugs into the same pipeline (03 §3.8) | Glenn |

**Still open (proposed values are used in this spec until decided):**
- **Revenue model** (Troika OPEN-ITEMS CR-10). Proposed: a 10% commission on the goods subtotal, held in config.
- **Default slot price visibility** (CR-11). Proposed: `approved_vendors`.

## 3. Scope

**In the prototype:**

| # | Feature | Spec |
|---|---|---|
| F1 | Slot price privacy: organizers choose who sees slot prices | 01, 02 |
| F2 | Vendor product catalog: products with a price, photo, category, and a "sold out today" switch | 01, 02 |
| F3 | The market's online page: consumers see an event's vendors and what they sell, before and during the market | 01, 02 |
| F4 | Consumer accounts: sign up, phone, delivery addresses with a map pin | 01, 02 |
| F5 | Ordering: a basket from one booth, place the order, the vendor accepts or declines with a reason, time limits. On `feat/multi-booth-basket`: one basket across every booth at a market, one payment and one delivery | 01, 02, 05 |
| F6 | Payment in test mode: pay after acceptance through Maya Checkout's sandbox, confirmed by asking Maya (and by webhook when one arrives) | 01, 03 |
| F7 | Delivery: one provider interface with `test_courier` (built, books on its own, B8), `staff_maxim` (built, by hand and the fallback), `grabexpress` (sandbox) and `maxim_business` (reserved), a staff delivery console, and tracking shown to the consumer | 01, 02, 03 |
| F8 | Order alerts: the vendor's order inbox refreshes every few seconds and plays a sound. Email at every step | 02, 03 |
| F9 | Staff tools: all orders, deliveries that need staff, and the delivery log | 02 |
| F10 | Commission bookkeeping: the rate is copied onto each order. No money moves | 01 |

**Not in the prototype:** real money (live payments, payouts, refunds), food ordering, cash on delivery, orders outside market hours or before the market, multi-booth baskets (built on `feat/multi-booth-basket`, not merged: 05), **ordering from pop-ups** (they have no slot assignment, so ordering covers organizer events only), reviews and ratings, chat, push and SMS, a native app, and production deployment.

## 4. Canonical names

Every file in `docs/event-shop/` uses these names. The conventions follow `docs/data-model.md` §1: uuid keys, snake_case, `timestamptz`, a Postgres enum for each status, `numeric(10,2)` plus `currency`, and no hard deletes.

**People:**
- **Consumer:** any signed-in user placing an order. The prototype adds **no new role row**. A consumer is a user, and placing an order needs a phone number and a delivery address. The age (18+) and legal acceptance rules stay as they are.
- **Vendor:** the owner of the booth.
- **Staff:** Creavent admins (`users.is_admin`).

**Slot price privacy:** `events.slot_price_visibility`, enum `slot_price_visibility`.
- `all_vendors`: today's behaviour.
- `approved_vendors`: a slot's price is shown only to vendors whose application for that event is approved, and to the organizer and admins. Everyone else, whatever roles they hold, sees "Price shared after approval".
  - The API leaves the price fields out entirely (with `pricesHidden: true`); the screens don't just hide them.
  - The organizer's "Preview as vendor" shows what a vendor without an approved application sees.
- New events default to `approved_vendors` (CR-11). Existing events become `all_vendors`.

**Products:**
- `products`: vendor_profile_id, name, description, price, currency, category_id, is_active, sold_out_until, sort_order, deleted_at.
- `product_photos`.
- A product can be ordered when it is active, not sold out, and its category is not in `ORDER_EXCLUDED_CATEGORY_SLUGS` ("Food and drinks").

**Addresses:** `delivery_addresses`: user_id, label, recipient_name, phone, address_line, **landmark**, barangay, **barangay_psgc_code**, city, latitude, longitude (at least 6 decimals), **plus_code**, **pin_source** (`gps`, `search`, `drag`), **gps_accuracy_m**, **pin_confirmed_at**, **google_place_id** (optional), notes, is_default, deleted_at.
- **Map and search (Q16, research 2026-11-29):** Google Maps JavaScript API with Place Autocomplete (New), using session tokens and the location field only, limited to Davao City.
  - The consumer always confirms or drags the pin.
  - The barangay is worked out by us from the official PSGC barangay boundaries (offline), so the stored text is our own data.
  - The Plus Code is computed locally.
  - Fallback if Google's terms or cost become a problem: MapLibre with LocationIQ or Stadia.
  - **Open (Q16a, lawyer list):** Google's terms limit storing Google-derived coordinates to 30 days, and it's unclear whether a pin the consumer drags counts. This matters for saved addresses.
- **The venue** uses the same location fields (`landmark`, coordinates, `plus_code`, barangay with PSGC code).
  - **The organizer sets them** in event setup (the Details tab), using the same map pin component as consumer addresses.
  - Ordering at an event needs a confirmed venue pin. This is built in B3 with the address pin.

**Ordering status is always live.** Whether ordering is open at an event (the window, the switches, the venue pin, the fee config) is read live by the browser. It is never part of the cached market page, so fixing a setting takes effect without a cache refresh.

**Staff handoff to Maxim:**
- No evidence was found that Maxim accepts pasted coordinates, map links, Plus Codes or deep links. Users search, then drag the pin.
- The staff console shows one copy block per leg: name and phone, landmark, address, barangay and city, pin coordinates, Plus Code, and a Google Maps link (`https://www.google.com/maps/search/?api=1&query=<lat>%2C<lng>`). Plus "Copy coordinates" and "Open map" buttons.
- Staff search the landmark in Maxim, match the pin to the open map, and paste the block into Maxim's comment field.
- One test booking settles the rest (Q27): whether Maxim's search takes coordinates or a Plus Code, how long the comment can be, whether links are tappable for the driver, and how far the pin snaps.
- Placing an order needs **both** the account phone (`users.phone`) and the address's recipient phone. The recipient phone defaults to the account phone.
- The address city must be in `DELIVERY_AREA_CITIES`.

**Privacy notices and switches** (research 2026-11-29, Troika KB research §8; **not legal advice, pending the lawyer**):
- **Lawful basis.** Sharing an order's details with the courier, the rider and the vendor is needed to fulfil the order. So the basis is **contract** (Data Privacy Act §12(b)), not consent.
- **A notice, not a checkbox.** NPC Circular 2020-03: "In cases where consent is not required, a privacy notice is sufficient". So checkout shows a short notice beside "Place order" and **no consent checkbox**. The draft wordings are in research §8 and go to the lawyer.
- `orders.courier_consent_at` keeps its name but records that the notice was shown when the order was placed. It is not consent under the law.
- `vendor_profiles.orders_enabled_at`: the vendor turned on ordering and **accepted the Vendor Terms** (a checkbox for terms acceptance). The terms say their name, phone and booth location go to the courier and rider, and that they may use a buyer's number only for that order. Null means the vendor doesn't take orders.
- **The consumer is told** at checkout and on the order page that the vendor sees their first name, barangay, city and mobile number.
- `events.ordering_enabled`: the organizer's switch, default on. When it's off, nobody can order at that event. **Ordering also needs the venue's latitude and longitude.** They are optional on events today (`apps/api/prisma/schema.prisma`, events), and couriers and staff need them for pickup.

**Maxim account for `staff_maxim`:** Maxim's customer terms are "addressed to any natural person". Until Maxim says a company can hold an account, one named staff member holds Troika's Maxim account and does every staff booking.

**Products shown but not orderable:** food products, and products from vendors who don't take orders, appear on the market's page marked "Buy at the booth".

**Orders:**
- `orders`: reference `ORD-0001`, event_id, slot_assignment_id, vendor_profile_id, consumer_user_id, status, subtotal, delivery_fee, delivery_distance_km, delivery_fee_basis (`formula`, `courier_quote`), commission_rate, commission_amount, total, currency, pickup_snapshot, dropoff_snapshot, decline_reason, decline_note, canceled_by (`consumer`, `vendor`, `staff`, `system`), cancel_reason, courier_consent_at, accept_by, pay_by, plus timestamps.
- `order_items`: order_id, product_id, name_snapshot, unit_price, quantity, line_total.

**`order_status`:**
- `placed` → `accepted` (vendor) | `declined` (vendor, reason required) | `expired` (no answer by `accept_by`) | `canceled`
- `accepted` → `paid` (Maya confirms the payment) | `payment_expired` (not paid by `pay_by`) | `canceled`
- `paid` → `completed` (delivery delivered) | `failed` (delivery failed and staff close it)

**Who can cancel `placed` and `accepted` orders:**
- the consumer
- the vendor, with a reason (for example, accepted by mistake)
- staff
- the system, when the event is hidden or canceled, or the vendor's role is suspended

A `paid` order is never canceled: it ends as `completed` or `failed`.

- **The reason is stored.** A vendor or staff cancel records it in `orders.cancel_reason`. A system cancel records why (event hidden, event canceled, vendor suspended).
- **Turning ordering off doesn't touch open orders.** If the organizer switches `ordering_enabled` off mid-market, or a vendor turns off taking orders, only new orders stop. Orders already `placed` or `accepted` finish normally.

**Window check:** only placing an order checks the ordering window. Accepting and paying have their own deadlines (`accept_by`, `pay_by`).

**`order_decline_reason`:** `out_of_stock`, `sold_at_booth`, `closing_soon`, `cannot_hand_over`, `other` (a note is required).

**Payments:** `order_payments`: order_id (unique: one payment record per order), provider (`maya`), status, amount, currency, provider_reference, provider_checkout_id, checkout_url, provider_status, method, checked_at. `order_payment_status`: `pending`, `paid`, `expired`, `failed`, `refunded`.
- **One payment record, one checkout at a time.** Maya makes a failed or cancelled checkout final, so a retry needs a new one. The record keeps the order's money; each "Try again" replaces its provider fields (reference, checkout id, URL) with a new checkout's, once Maya has said the old one is final (01 §2.9).
- `payment_webhook_events`: provider event id (unique), type, payload, received_at, processed_at. Every webhook is applied once per event id. Maya sends none, so the id is the payment id and its status.
- `failed` means the current checkout ended without payment (declined, or the consumer left Maya's page). The order stays `accepted`, and the consumer can try again until `pay_by`.
- A Maya checkout lasts 1 hour, fixed. The `pay_by` job cancels it through the API, then sets the order to `payment_expired`.
- **QR Ph is not shown on Maya's sandbox page.** Every pay screen says never to scan a payment QR code with a real banking app, and not to use Google Pay with a real card (03 §2.6).
- **`refunded` is a record only:** staff mark it after handling a refund outside the prototype (test mode, no money moves). It is used when a paid order fails, or when a payment arrives after the order is `payment_expired`.
- **A late payment** is recorded as `paid` on the payment, leaves the order as it is, and alerts staff to refund it. This covers a payment that arrives after the order is `payment_expired` **or** `canceled`.

**Deliveries:**
- `deliveries`: order_id, provider, status, external_ref, quote_amount, fare_amount, rider_name, rider_phone, vehicle_plate, tracking_url, attempts, last_error, claimed_by_user_id, claimed_at, booked_at, delivered_at.
  - **At most one active delivery per order.** Active means `pending`, `booking`, `needs_staff`, `booked`, `rider_assigned` or `picked_up`.
  - **Rebooking** (for example, staff book in Maxim after a GrabExpress failure) ends the old row as `failed` or `canceled` and creates a new row with the new provider.
  - **Staff claim a delivery before booking it** (`claimed_by_user_id`), so two people never book the same one.
- `delivery_events`: a log of every webhook, provider call and staff action, with its payload and at most one evidence file per row.
- `delivery_provider`: `staff_maxim`, `grabexpress`, `maxim_business`, `test_courier`.
  - `test_courier` (B8) is the prototype's stand-in courier: it books at once and moves a step every `TEST_COURIER_STEP_SECONDS`, test mode only (03 §3.8).
  - `maxim_business` is **reserved**: an enum value and an interface stub only, until Maxim confirms its business delivery service works in Davao.
  - `maxim_web` is **not built** (on hold, see §2).

**`delivery_status`:**
- **API providers (`test_courier`, `grabexpress`):** `pending` → `booking` → `booked` → `rider_assigned` → `picked_up` → `delivered`. Courier updates may skip forward steps. A failure at any active step → `needs_staff`.
  - **Retry:** `booking` → `pending` is allowed for the booking job only, and only when the provider confirmed that nothing was booked (`retry_booking`). An unclear result goes to `needs_staff`, never back to `pending`.
- **`staff_maxim`:** `pending` → `needs_staff` (waiting for a staff member to claim it and book it in Maxim). Staff then move it to `booked` (booking reference entered), `rider_assigned`, `picked_up` and `delivered`.
- **Exits:**
  - From `needs_staff`, staff move it forward as above, or end it as `failed` or `canceled`.
  - `canceled` is only possible before `picked_up`. After pickup, a delivery that doesn't arrive ends as `failed`.

**Config** (in `apps/api/src/config.ts` style, read at start):

| Key | Prototype value | Meaning |
|---|---|---|
| `ORDER_ACCEPT_MINUTES` | 5 | Time the vendor has to answer (Glenn) |
| `ORDER_PAY_MINUTES` | 10 | Time the consumer has to pay after acceptance (research, see the payment window rules below) |
| `ORDER_PAY_EXTENSION_MINUTES` | 5 | One extension the consumer can take, offered in the last minute. 15 minutes at most |
| `ORDER_CUTOFF_MINUTES` | 60 | No new orders this long before the market closes for the day. This leaves room for the vendor to answer (5), the consumer to pay (10, or 15 with the extension), and a rider to arrive before the booth closes |
| `DELIVERY_BASE_FEE` | ₱50 | What the first `DELIVERY_BASE_KM` cost. Lalamove's Davao card gives ₱47 for 2 km, its Northern Mindanao card ₱51 |
| `DELIVERY_BASE_KM` | 2 | Kilometres included in the base fee. Follows the motorcycle taxi convention (assumed) |
| `DELIVERY_PER_KM` | ₱7 | Each road kilometre after the base distance. Between Lalamove Davao (₱6) and Northern Mindanao (₱8) |
| `DELIVERY_ROAD_FACTOR` | 1.4 | Turns straight-line distance into road distance. Studies of world cities give 1.3 to 1.4; no Philippine study was found. Calibrate it |
| `DELIVERY_MIN_FEE` | ₱50 | The lowest fee charged |
| `DELIVERY_MAX_KM` | 15 | In road km (about 10.7 km straight-line). Longer trips can't be ordered: "Too far for delivery from this market" |
| `DELIVERY_ROUND_TO` | 5 | The fee is rounded **up** to the nearest ₱5 |
| `DELIVERY_AREA_CITIES` | Davao City | Addresses outside these cities can't be used |
| `STAFF_ALERT_EMAILS` | empty (meaning every admin) | Who gets staff alerts (needs_staff, late payments) |
| `ORDER_COMMISSION_RATE` | 0.10 | Proposed (CR-10). Applied to the goods subtotal, not to delivery |
| `ORDER_EXCLUDED_CATEGORY_SLUGS` | the "Food and drinks" slug | Non-food first |
| `DELIVERY_PROVIDER` | `test_courier` | Which provider new deliveries use. `staff_maxim` stays selectable (03 §3.8) |
| `TEST_COURIER_STEP_SECONDS` | 60 | Seconds between the test courier's steps (03 §3.8) |
| `PAYMENTS_MODE` | `test` | The API and worker refuse to start unless payments use Maya's sandbox (03 §2.7) |

**Money in an order:**
- The consumer pays the goods subtotal plus the delivery fee.
- Creavent (Troika) pays the courier.
- The commission is the commission rate times the subtotal, rounded half up to the centavo.
- The vendor would receive the subtotal minus the commission.
- In the prototype nothing is paid out: these are recorded numbers only.

**Delivery fee** (Glenn, 2026-11-29: "smart and in line with how these are calculated from distance"; replaces the flat-fee idea):
- **Distance.** `distance_km` = the straight-line (haversine) distance from the venue's pin to the drop-off pin, times `DELIVERY_ROAD_FACTOR`. No map or routing service is needed, because both pins are already stored.
- **Fee for `staff_maxim`.** `DELIVERY_BASE_FEE` + `DELIVERY_PER_KM` × max(0, `distance_km` − `DELIVERY_BASE_KM`), at least `DELIVERY_MIN_FEE`, rounded up to the nearest `DELIVERY_ROUND_TO`.
- **Fee for `grabexpress`.** The courier's own quote at placement.
- **Too far.** A trip over `DELIVERY_MAX_KM` can't be ordered. This works alongside the `DELIVERY_AREA_CITIES` check.
- **Locked at placement.** The fee and its basis are stored on the order: `orders.delivery_distance_km`, and `orders.delivery_fee_basis` (`formula` or `courier_quote`). Later config changes never change a placed order. Troika pays the actual fare and absorbs any difference.
- **Shown early.** A shop shows "Delivery from ₱[base fee]" until the consumer has an address. Once they have one, the basket bar and checkout show the exact fee and distance.
- **Calibrated with real fares.** Staff already record Maxim's actual fare when booking (`deliveries.fare_amount`). The B7 metrics page compares the charged fee with the actual fare, and with distance, so the config values can be tuned on evidence.
- **Starting values** (research 2026-11-29, Troika KB `products/creavent-delivery-research.md` §6): fees of ₱50 at 2 km, ₱75 at 5 km, ₱95 at 8 km, ₱120 at 12 km and ₱145 at 15 km (road km). That is 6 to 20% above Lalamove's Davao card.
  - Maxim's Davao delivery tariff isn't published.
  - **Before a pilot**, staff get Maxim app quotes without booking, from a venue to five addresses at about 2, 5, 8, 12 and 15 km, at midday, at evening peak and in rain. Then adjust `DELIVERY_PER_KM`, `DELIVERY_BASE_FEE` and `DELIVERY_ROAD_FACTOR`.
- **Missing fee config never stops the app.** If any delivery fee key is unset or invalid, the API and worker still start. The ordering endpoints alone answer 503 "Ordering is temporarily unavailable", and the market page hides ordering.

**Payment window** (research 2026-11-29: GCash checkouts time out at 10 to 15 minutes at Airwallex, Antom and Xendit; ticket carts hold for 10 minutes with one extension):
- **The timer is ours.** A Maya checkout lasts an hour and its expiry can't be set. `pay_by` = acceptance time + `ORDER_PAY_MINUTES`, and the job cancels the checkout at Maya then.
- **One extension.** In the final minute the page offers "Need 5 more minutes?". Taking it moves `pay_by` once, by `ORDER_PAY_EXTENSION_MINUTES`. The button stays usable for well over 20 seconds (WCAG 2.2.1). Record it in `orders.pay_extended_at`.
- **Never release stock mid-payment.** Maya refuses to cancel a checkout whose payment is being authenticated or is paid. In that case the `pay_by` job reads the payment: paid ends it `paid`; in progress keeps the hold, shows "Confirming payment…", and asks again each minute; failed ends it `payment_expired`.
- **The countdown is plain.** It shows mm:ss to the server's `pay_by` and the clock time in words ("Items go back to the booth at 2:41 PM"). It is never salesy: studies found countdowns don't raise purchases.

**Ordering window:**
- The event is `announced`, not hidden, has `ordering_enabled` on, and has the venue's latitude and longitude.
- The vendor's slot assignment is `reserved`, and the vendor has `orders_enabled_at` set.
- The current time is inside one of the event's days, between that day's opening hour and its closing hour minus `ORDER_CUTOFF_MINUTES`, in Asia/Manila time.

**Snapshots:**
- `pickup_snapshot` and `dropoff_snapshot` are copied when the order is placed, so later profile or address edits don't change a booked delivery.
- Their exact keys are defined in `01-data-and-api.md` §9.2, which is the source for them.

**Retention** (research 2026-11-29, research §8; proposed, pending the lawyer). Financial records are kept, and the personal data in them is removed on its own schedule:

| Data | Keep | Remove personal data | Basis |
|---|---|---|---|
| Orders, items, amounts, commission | 5 years after that tax year's return deadline | Replace the buyer's identity with an internal ID 2 years after delivery, if tax rules allow | NIRC §235 as amended by RA 11976 (5 years); Consumer Act Art. 169 (2-year claims) |
| Pickup and dropoff snapshots | n/a | Phone numbers and map pins: 30 days after delivery. Names, barangay, city: 2 years | DPA IRR §19(d); RA 7394 |
| Delivery logs | Fee lines: 5 years | Rider details: 30 days. Status trail without personal data: 2 years | Same |
| Payments and webhook events | ID, amount, fee, status, dates: 5 years | Strip payer name, email and phone from payloads after reconciliation (90 days) | NIRC §235 |
| Address deleted by the user | n/a | At once: the row stays (`deleted_at` set, no hard deletes), and every personal field on it is cleared in the same step. Copies in past orders follow the snapshot row | DPA IRR §34(e) |
| Account closed by the user | Order and payment rows as above | Profile, login and addresses within 30 days, unless an order or dispute is open | DPA IRR §19(d) |

The 30-day and 90-day periods are business choices, not legal requirements. Before a pilot, write a retention schedule (DPA IRR §26(e)(5)).

**Before a pilot** (research §8):
- The Internet Transactions Act's e-marketplace rules ask platforms to collect a vendor's photo ID and keep a merchant list. IDs are sensitive personal information, which can make NPC registration mandatory.
- Data breaches are reported to the NPC within 72 hours.

**Writing:** follow `docs/design-brief.md` §4. Sentence case, no em dashes, peso and date formats, "Approved by Creavent", and never "verified".

**Base rules the prototype changes:**
- `docs/architecture.md` says no job expires anything, and that there are no live updates and no polling. The prototype adds jobs that expire orders (`accept_by`) and payments (`pay_by`), and a vendor order inbox that refreshes every 5 seconds while it's open (a shortcut, with web push as the upgrade).
- `docs/feature-specification.md` says Creavent never processes money, has no attendee accounts and no product catalogs (§9). The prototype adds all three, with payments in test mode only.

## 5. Spec files

| File | Contents |
|---|---|
| `00-overview.md` | This file: why, decisions, scope, canonical names |
| `01-data-and-api.md` | Tables, migrations, status-change functions, endpoints and their guards, jobs |
| `02-flows-and-pages.md` | User flows with edge cases, new and changed pages, acceptance criteria |
| `03-payments-and-delivery.md` | Maya Checkout in its sandbox, the delivery provider interface, the test courier, staff_maxim, GrabExpress sandbox, maxim_business (reserved), maxim_web (on hold), webhooks, alerts |
| `04-build-plan-and-designs.md` | Build phases and milestones, the screens to design, open questions |
| `05-multi-booth-basket.md` | One basket across every booth at a market: market orders, one payment, one delivery, refunds. Built on `feat/multi-booth-basket`, not merged until the pickup point is decided |
