# Creavent prototype: flows and pages

**Status:** draft spec, waiting for founder review. It covers features F1 to F9 from the user's side (00 §3). F10 (commission bookkeeping) shows only in the vendor's order breakdown and on staff screens. The data, endpoints and jobs behind each step are in `01-data-and-api.md`, and Maya and the couriers in `03-payments-and-delivery.md`. If this file and `00-overview.md` disagree, 00 wins, and the disagreement is listed in §7.1.

Last updated: 2026-12-01 (B8: P8, P9 and §4.2 for the test courier)

## How to read this

- The flows follow `docs/user-flows.md`: who and when in italics, a **goal**, the main path as numbered steps, **edge cases** ("(screen)" means wording or screen behaviour only, with no new rule), then **acceptance criteria** written as Given, when, then.
- References:
  - "00 §N" is `docs/event-shop/00-overview.md`. "Spec §N" is `docs/feature-specification.md`. "Flows §N" is `docs/user-flows.md`. "Sitemap §N" and "Brief §N" are `docs/sitemap.md` and `docs/design-brief.md`.
  - "Research §N" is Troika's `products/creavent-delivery-research.md` (outside this repo, read 2026-11-29).
  - Code paths are relative to the repo root, with line numbers at the time of writing.
- **(inferred)** marks a conclusion that no source states. **(proposed)** marks a value or rule this file sets for the founders to confirm. Everything else cites a source.
- Copy in quotes is the interface text. It follows Brief §4: sentence case, "you", no emoji, no em dashes, ₱1,250, "Sat, Dec 19 · 7:02 PM", 12-hour times without ":00", mono for codes.

**The example used throughout** (seed data, not real):
- **Lanang Holiday Flea** at Sampaguita Event Grounds (an invented venue), Fri, Dec 18 to Sun, Dec 20 · 3 PM to 11 PM daily. With `ORDER_CUTOFF_MINUTES` at 60, the last orders are at 10 PM each day (00 §4, ordering window).
- **Lola's Ukay** at slot `B-04`.
- **Order `ORD-0042`:** 1 Denim jacket at ₱450 and 1 Vintage tote at ₱800. The subtotal is ₱1,250, delivery is ₱80 for 6.2 km and the total is ₱1,330. The ₱80 is an example fee: the distance formula for `staff_maxim` with 00 §4's starting values gives 50 + 7 x 4.2 = ₱79.40, rounded up to ₱80 (00 §4, Delivery fee). The starting fee is written "₱[base fee]" (`DELIVERY_BASE_FEE`, ₱50 to start). The commission at 10% is ₱125, so the vendor would receive ₱1,125 (00 §4, money in an order).
- **Timers:** placed Sat, Dec 19 · 7:02 PM, so `accept_by` is 7:07 PM (`ORDER_ACCEPT_MINUTES` 5). Accepted at 7:05 PM, so `pay_by` is 7:15 PM (`ORDER_PAY_MINUTES` 10), or 7:20 PM after the one extension (`ORDER_PAY_EXTENSION_MINUTES` 5, 00 §4, payment window).

---

## 1. Roles and entry points

| Role | Who (00 §4) | Account | Enters at | New in the prototype |
|---|---|---|---|---|
| Visitor | Anyone signed out | None | `/`, an event page, a shared link to a market's online page or a booth | Browses the online page, booths and products. Can fill a basket. Can't order |
| Consumer | Any signed-in user placing an order. **No role row** | The usual signup (spec §1): name, email or Google, 18 or older, terms and privacy | A booth's basket ("Review order"), or `/orders` | Checkout, orders, delivery addresses |
| Vendor | Owner of the booth (vendor role) | Yes | `/vendor` | Products, Orders (the inbox) |
| Organizer | Organizer role | Yes | `/organizer` | "Who sees slot prices" on the Slots tab |
| Staff | Creavent admins (`users.is_admin`) | Created by the team (spec §1) | `/admin` | Deliveries (the console), Orders |

One person can hold several of these. A vendor or an organizer can order from another vendor's booth as a consumer. Nobody can order from their own booth (P10).

### 1.1 How a consumer signs up and reaches ordering

**Today a signed-in user with no role is pushed into onboarding:**
- `homePath` sends a user with no role to `/onboarding` (`apps/web/src/lib/queries.ts:47`).
- The email link lands on `/verify-email`, which goes to `/onboarding` (`apps/web/src/components/auth/verify-email-result.tsx:22`).
- Google sign-in on `/login` falls back to `/onboarding` (`apps/web/src/components/auth/login-form.tsx:68`).
- `/signup` offers only "Sell at events" and "Run events" (`apps/web/src/components/auth/sign-up-form.tsx:21-24`), with the line "Shopping only? You can browse every event without an account." (`sign-up-form.tsx:69`).

**Changes for consumers:**
1. `/signup` gets a third choice, **Shop at markets**, listed first: "Shop", "Sell", "Run events". As today, the choice is not stored (spec §1). `/signup?for=shop&next=<path>` pre-selects it, and so does `/signup` with no choice in the link (B3a). With Shop, the email link returns to `next` (the checkout the consumer came from), or to `/` when there is none.
2. The signup line becomes "Browsing is open to everyone. You need an account to order."
3. `homePath` sends a user with no role (and not an admin) to `/` instead of `/onboarding`. Vendors and organizers in the middle of onboarding are not affected: onboarding step 1 adds the role row (flows §1, acceptance criteria), so they still go to `/onboarding` (`queries.ts:48`). The only users who change are those who signed up and never finished step 1. They reach onboarding again from "Become a vendor" or "Become an organizer" in the account menu (`apps/web/src/components/layout/account-menu.tsx:66-75`) (inferred).
4. Google sign-in falls back to `homePath` instead of `/onboarding`. It returns through `/login?next=`, which sends a new Google user to the terms first, keeping `next`, then to `next` or `homePath` (B3a). The terms page always returns to the page that sent the user there.
5. There is no consumer onboarding. New terms still come first (`apps/web/src/components/layout/session-gate.tsx:13`).

**The path to a first order:**
1. A visitor opens an event page and taps **Shop online**, or opens a shared link to the market's online page or a booth.
2. They browse, open products, and add them to a basket from one booth. No account is needed for this.
3. **Review order** opens the checkout. Signed out, it shows "Log in or create an account to order" with **Continue with Google** first (it needs no email link, so it is the quickest way back), then **Log in** and **Create account**. All three carry `next` back to the checkout. The checkout URL carries the basket (`?items=<productId>.<quantity>,...`, P5), so `next` carries it too. The query string survives the trip through log in (`session-gate.tsx:38-39`).
4. They sign up with Shop pre-selected, confirm their email from the link, and land back on the checkout with their basket, read from `next` and checked again by the quote (P5). This works in any browser. Some email apps open links in their own browser, which doesn't share what this browser stored (Gmail on iPhone is the likely case: to verify on real phones), so the basket must not depend on browser storage alone.
5. The checkout asks for a mobile number when the account has none, and for a delivery address with a map pin (P4).
6. They place the order (P5).

---

## 2. User flows

| # | Flow | Who | Features |
|---|---|---|---|
| P1 | Choose who sees slot prices | Organizer, vendors | F1 |
| P2 | Manage products and mark one sold out today | Vendor | F2 |
| P3 | Visit a market's online page before and during the market | Visitor, consumer | F3 |
| P4 | Consumer account: sign up, phone, delivery addresses | Consumer | F4 |
| P5 | Build a basket from one booth and place an order | Consumer | F5 |
| P6 | Answer an order from the booth | Vendor | F5, F8 |
| P7 | Pay after acceptance | Consumer | F6 |
| P8 | Delivery: booking, tracking, delivered or failed | Consumer, vendor | F7 |
| P9 | Staff: delivery console, all orders, closing a failed order | Staff | F7, F9 |
| P10 | Cancellations and edge cases | Everyone | F5 to F9 |

The path to a delivered order: **P2 → P3 → P4 → P5 → P6 → P7 → P8 (with P9 for `staff_maxim`).**

---

## P1. Choose who sees slot prices

*Organizer, in event setup. Vendors see the result on Browse events, the event page and the apply form.*

**Goal:** keep an event's slot prices away from rival organizers, while vendors the organizer approved still see what they will pay.

**Why:** the vendor role is self-serve with no review (research §1.1, `apps/api/src/onboarding/onboarding.service.ts:88-97`), and the vendor view checks only that a vendor role exists (research §1.1). So any organizer who adds the vendor role sees every rival's fee ranges, and exact slot prices on events where vendors pick a preferred slot (research §1.1).

**Main path**
1. On `/organizer/events/[id]`, Slots tab, the organizer finds a new panel, **Who sees slot prices**, next to "How slots are filled" and "Slots per vendor" (`apps/web/src/components/events/slots-tab.tsx:71-110`).
2. It has two choice cards (brief §10, `.opt`):
   - **Approved vendors only**: "Vendors see your prices once you approve their application. Everyone else sees 'Price shared after approval', including organizers who also sell. Vendors apply without knowing the price, so some may ask you first."
   - **All vendors on Creavent**: "Any signed-in vendor can see your prices, including organizers who also sell."
3. New events start on **Approved vendors only**. Events created before the prototype start on **All vendors on Creavent** (00 §4).
4. Picking a card saves it at once with the other slot settings (the `saveSettings` pattern, `slots-tab.tsx:60-64`). Toast: "Saved. Only approved vendors see your slot prices." or "Saved. All vendors see your slot prices."
5. Vendors see prices as in the table below, from the next page load.

**What each viewer sees**

| Viewer | `all_vendors` | `approved_vendors` |
|---|---|---|
| Signed-out visitor, or a signed-in user with no vendor role | No prices. Public pages never show them (research §1.1) | Same |
| Vendor with no application at this event, or one that is submitted, declined, withdrawn or removed | Fee ranges and slot prices (today's behaviour) | "Price shared after approval" |
| Vendor whose application at this event is approved, with or without a slot | Prices | Prices |
| A vendor's own assigned or reserved slot, on their application page | The locked amount (flows §6), unchanged | Same. Their application is approved, and the locked amount is their own record |
| A rival organizer who also holds the vendor role | Treated as any vendor: prices | Treated as any vendor: "Price shared after approval", unless this event's organizer approves their application |
| The event's organizer | Everything in setup | Everything in setup. **Preview as vendor** shows the not-yet-approved view (00 §4), with a note |
| Admins | Everything | Everything (sitemap §3: admins see everything) |

**Where "Price shared after approval" replaces a price** (`approved_vendors`, vendor not approved):
- Browse events card: the fee (`apps/web/src/components/vendor-events/browse-events.tsx:161`).
- Event page, vendor view: "Slot fee" in the summary (`apps/web/src/components/vendor-events/event-page.tsx:143-144`).
- Event page, vendor view, "Slots and prices": each section row drops its price (`event-page.tsx:266`). One line above the list reads "Price shared after approval". Sizes, notes and open counts stay.
- Apply form: the total line reads "Price shared after approval". There is no slot picker: where vendors choose a preferred slot, the form says "Pick your preferred slot after you're approved, when you can see prices." and the summary reads "Pick after approval" (changed 2026-12-02).
- The API sends no price in these cases. Hiding it on screen is not enough, because a rival could read the response. The price fields are `packages/shared/src/event-page.ts:34, 76, 83` and `packages/shared/src/applications.ts:80`, filled in `apps/api/src/events/vendor-events.service.ts:91, 177, 185` and `apps/api/src/applications/vendor-applications.service.ts:487` (research §1.1).

**After approval** (changed 2026-12-02)
- The application page of an approved vendor without a slot has a slot card. It shows in both slot modes, and on `all_vendors` events too. Where the organizer assigns slots it is read only, titled **Slot prices**. **(screen)**
  - Where vendors choose, the card is titled **Pick a preferred slot** (or **Pick preferred slots**) and the vendor picks on it, so there is no separate Preferred slot card. A waiting vendor gets it too where prices aren't private. **(screen)**
    - A notice says "You can now pick your slot here. Open a section and tap an open slot. Your pick isn't reserved until the organizer assigns it." ("You can change your pick here." once one is saved.) The first section with an open slot starts open, unless a saved pick's section does.
    - Tapping a tile changes nothing until **Prefer B-01** is pressed. The picks and their total stay below the sections, whichever section is open, and on phones stick above the tab bar while unsaved. Up to as many slots as the vendor asked for; tapping a pick unpicks it. **Clear pick** removes a saved pick. A saved pick since taken is named: "A-02 is taken now."
    - The vendor floor plan is linked from the card. Changing the slot of an unpaid assignment still uses the separate pick page, since it releases the slot.
  - One row per section, with its price or price range, size (or how many prices) and open count. Tapping a row shows its slots as tiles, one section at a time. The section holding the vendor's pick starts open, and the pick is filled; taken slots are crossed out.
  - Where a section's slots differ in price, size or note, the tiles are grouped, each group headed by its size, note, open count and price, cheapest first, with "Price to follow" last.
  - A section with more than four such groups has no headers: each tile shows its price ("TBA" without one), and the sizes and notes are listed below with their slots.
- Its status line reads "You're approved, and you can now see slot prices.", followed by "Pick a preferred slot." or "Check your preferred slot." where vendors choose. The approval email says the same.
- Slot pick tiles (apply form and pick page) show each price under the slot's label, since phones have no hover. **(screen)**

**Edge cases**
- **A waiting vendor on an event where vendors choose:** the application page's preferred slot card says "Pick your preferred slot after you're approved, when you can see prices." A pick made before the organizer made prices private stays, and can be cleared but not changed.
- **The organizer assigns before the approved vendor picks:** assigning works as before. The vendor sees the locked amount and can release the slot until the payment is approved.
- **The organizer switches to "Approved vendors only" after vendors have seen the prices:** prices disappear for unapproved vendors from the next page load. The panel says "Vendors who already saw your prices may have noted them." **(screen)**
- **A vendor applies without seeing a price:** the apply form says "Price shared after approval. You see it before you pay, and you can still release the slot then. Ask the organizer using the contact details on this page." (Releasing is allowed until the payment is approved, brief §4 examples.) The organizer's contact details for vendors stay visible (`event-page.tsx:187-191`). **(screen)**
- **An approved vendor releases their slot:** the application stays approved (flows §9, acceptance criteria), so they still see prices.
- **An approved vendor is removed:** the application becomes `removed`, so prices hide again. Their own payment records stay readable (flows §9).
- **A slot is assigned:** the `slot_assigned` email and the application page show the locked amount, as today (spec §8.1, flows §6). Only approved vendors get assignments (spec §5), so nothing leaks.
- **Pop-ups:** they have no slots or prices (spec §4.7), so the panel isn't shown.

**Acceptance criteria**
- **Given** an organizer creates an event, **when** it is saved, **then** `slot_price_visibility` is `approved_vendors` and the Slots tab shows **Approved vendors only** selected.
- **Given** an event that existed before the migration, **then** it is `all_vendors`.
- **Given** an event set to `approved_vendors` and a signed-in vendor with no `approved` application at it, **when** they load `/vendor/events`, the vendor view of `/events/[slug]`, or `/vendor/events/[slug]/apply`, **then** every fee range and slot price in the API response is empty, and each screen shows "Price shared after approval" where the price was.
- **Given** the same vendor, **when** the organizer approves their application, **then** the next load shows the prices.
- **Given** the same vendor on an event where vendors choose a preferred slot, **when** they send a preferred slot with their application or change it while waiting, **then** the API refuses it with 409. **When** they are approved, **then** they can pick one, with prices shown.
- **Given** an approved vendor without a slot, **when** they open their application page, **then** every slot is listed with its price.
- **Given** a user with both roles who is not this event's organizer, **then** they see exactly what a vendor with the same application status sees.
- **Given** an event set to `all_vendors`, **then** every screen behaves as today.
- **Given** the event's organizer opens **Preview as vendor** on an `approved_vendors` event, **then** the preview hides prices and its alert reads "Preview: vendors you haven't approved see 'Price shared after approval'."
- **Given** anyone but the event's organizer tries to change the setting, **then** the API refuses it as for other Slots tab settings.

---

## P2. Manage products and mark one sold out today

*Vendor, on a phone, before or during a market.*

**Goal:** list what the booth sells, with a price and a photo, so consumers can browse and order it, and stop orders for an item that ran out.

Today a vendor's products are a free-text field and up to 8 profile photos with no price (spec §1.1, research §1.3). That stays as it is and still shows on the vendor page (spec §7.2). The catalog is new and separate. The free text isn't copied into it (proposed).

**Main path**
1. The vendor opens **Products** (`/vendor/products`): from the side menu on desktop, and from the dashboard or the Profile page on phones (§3.4).
2. The first time, the page is empty. It says: "Add the things you sell. Customers can order them during markets where your slot is confirmed." It ends with the **Take orders online** switch, off at first. Turning it on asks the vendor to accept the Vendor Terms (00 §4): a check box "I accept the Vendor Terms" (linked) with the line "When a buyer orders from your booth, we share your name, mobile number and booth location with the courier and its rider so they can collect the order." (a draft, for the lawyer to review). Accepting records `vendor_profiles.orders_enabled_at` (00 §4). While it is off, consumers see the products with "Buy at the booth". Then **Add a product**.
3. `/vendor/products/new` starts empty each time it is opened, and asks for:
   - **Photos:** up to 4 (proposed). The first one is the cover. **Add a photo** takes one with the camera or picks from the device: JPEG, PNG or WebP, up to 10 MB each, as for vendor photos (spec §1.1). Shown square (brief §12, vendor photos). Tapping a photo offers **Make cover** and **Remove photo** (changed 2026-12-03).
   - **Name** (required).
   - **Price** (required), with a "₱" prefix box (brief §10, input prefix).
   - **Category** (required): one of the shop's own categories (the ones on its profile). Asked only when there is more than one to choose from; a shop with one category gets it on every product without being asked (changed 2026-12-03).
   - **Description** (optional), behind **Add a description** until asked for (changed 2026-12-03).
   - Then **Save product**. The vendor lands back on the list with the toast "Denim jacket is listed." Or **Save and add another**: the same toast, and an empty form on the same page for the next product (changed 2026-12-03).
4. Each row in the list shows the cover, name, price, category, status badges, a **Sold out today** switch, **Move up** and **Move down**, and opens the edit form when tapped. A menu on the row ("Actions for Denim jacket") holds **Stop listing** (or **List again**) and **Delete product**, so neither needs the edit form (changed 2026-12-03). Above the status chips, **Search your products** narrows the list as the vendor types: every word must be in the product's name or category, in any order, ignoring case and accents. The chips count what the search leaves, nothing found offers **Clear search**, and Move up and Move down wait until the search is cleared (added 2026-12-04).
5. The edit form (`/vendor/products/[id]`) is the same form, plus **Stop listing** (or **List again**) and **Delete product**. Leaving either form without saving drops what was typed (changed 2026-12-03).
6. At the booth the last denim jacket sells. The vendor turns on **Sold out today** on its row, or from the **Sold out today** sheet on the Orders page (P6). Toast: "Denim jacket is sold out until the end of today."
7. The next morning it can be ordered again without any action.

**Rules**
- "Sold out today" sets `sold_out_until` to the end of the current day in Asia/Manila (proposed). Turning it off clears it.
- A product can be ordered when it is listed (`is_active`), not deleted, not sold out, and not in "Food and drinks" (00 §4, `ORDER_EXCLUDED_CATEGORY_SLUGS`), and its vendor has **Take orders online** on.
- Consumers see products in `sort_order`. Move up and Move down swap a product with its neighbour.

**Edge cases**
- **The product is food:** picking "Food and drinks" shows the help "Customers can see this product, but they can't order it online yet. They buy it at your booth." A shop that sells only food sees the same words on the form, with no category to pick. It shows on the booth page with a "Buy at the booth" tag and no Add button (00 §2: non-food first).
- **The vendor changes a price while orders are open:** orders already placed keep the price copied into `order_items.unit_price` (00 §4). Baskets are checked when the order is placed (P5).
- **The vendor marks a product sold out while an order for it waits:** the switch doesn't change orders. The toast only confirms ("Denim jacket is sold out until the end of today."). The warning stays on the row, under the switch, as an `al-warn` line: "1 new order has Denim jacket. Answer it in Orders." with **Open orders**, until that order is answered (the count comes back with the switch, 01 §5.1). A toast would vanish before a busy vendor reads it. The vendor declines that order with "Out of stock" (P6).
- **Stop listing:** consumers stop seeing the product at once. It stays in the vendor's list with a "Not listed" badge. Baskets that hold it are stopped at checkout (P5).
- **Delete product:** confirm "Delete Denim jacket? It disappears from your list. Past orders keep its name and price." It sets `deleted_at` (00 §4: no hard deletes).
- **No photo:** the booth page shows the photo placeholder (brief §10, `.ph`).
- **Reordering on a phone:** Move up and Move down buttons, 44 px each, rather than dragging (brief §13: touch targets, nothing that depends on hover) (inferred).
- **The vendor has no confirmed slot yet:** they can still build the catalog. The list header says "Your products show online at markets where your slot is confirmed."
- **The vendor role is suspended:** the list is read-only behind the suspension notice (spec §2.1, decision R8), and consumers stop seeing the booth (P10).
- **The shop no longer lists a product's category:** the edit form asks again, offering that category and the shop's current ones, so the product keeps it until the vendor changes it.
- **A product's category isn't one the organizer accepted for this vendor:** the catalog belongs to the vendor, not the event (00 §4 `products` has no event), so it still shows. See 04 §5 Q13.

**Acceptance criteria**
- **Given** a vendor whose role isn't suspended, **when** they save a product with a name of 1 to 80 characters, a price above ₱0 up to ₱99,999.99, an active category, and a description of up to 500 characters (all limits proposed, 01 §5.1), **then** a `products` row is saved with `is_active` true, `sold_out_until` empty, currency PHP, and `sort_order` after their last product. A missing or invalid field is refused with a message on that field.
- **Given** photos are attached, **then** up to 4 `product_photos` are saved in order. Only the vendor's own ready image files can be attached (as for vendor photos, flows §1 acceptance criteria).
- **Given** a vendor taps **Move up** on the third product, **then** it swaps `sort_order` with the second, and the booth page shows the new order.
- **Given** a vendor turns on **Sold out today** at 6:40 PM on Sat, Dec 19, **then** `sold_out_until` is the end of Sat, Dec 19 in Manila. The booth page shows "Sold out today" with no Add button, and an order with it is refused. **When** it is Sun, Dec 20, **then** the product can be ordered again.
- **Given** **Stop listing**, **then** `is_active` is false and the product is gone from every consumer page. **List again** reverses it.
- **Given** **Delete product** is confirmed, **then** `deleted_at` is set, the product leaves the vendor's list, and `order_items` keep `name_snapshot` and `unit_price`.
- **Given** a product in "Food and drinks", **then** consumers see it with "Buy at the booth", there is no Add button, and the API refuses it in an order.
- **Given** a vendor turns on **Sold out today** for a product that a `placed` order holds, **then** the toast only confirms, and the row (or the Sold out today sheet row) shows "1 new order has Denim jacket. Answer it in Orders." until no `placed` order holds it.
- **Given** a vendor turns on **Take orders online**, **then** it needs the Vendor Terms check box ticked, and `orders_enabled_at` is set. **Given** it is off, **then** every product of theirs shows "Buy at the booth" and the API refuses orders from their booth.
- **Given** anyone but the product's vendor asks for it through the vendor endpoints, **then** they get Not found.

---

## P3. Visit a market's online page before and during the market

*Visitor or consumer, phone first.*

**Goal:** see who is selling and what, before going to the market or ordering. Order once the ordering window is open.

**Main path: before the market**
1. On an announced flea market or bazaar, the event page shows a **Shop online** card below the "When and where" card: "Shop this market online. Order from the booths for delivery during market hours, until 1 hour before closing." Button: **Shop online**.
2. `/events/[slug]/shop` opens. At the top:
   - the date stamp, the event name, the schedule and the venue
   - the ordering banner: "Ordering opens Fri, Dec 18 · 3 PM. Browse now and order once the market opens."
   - the category chips with counts (brief §10, `.chip`) and a search box, "Search this market".
3. Below come vendor cards. Each has the avatar, shop name, slot (`B-04`, mono), categories, a sideways row of up to 6 product tiles, and **See all 14 products**.
4. Tapping a vendor opens the booth, `/events/[slug]/shop/[vendorSlug]`. It shows the shop header (avatar, name, slot, categories, a link to the vendor page) and a grid of products. Each tile has the photo, name and price.
5. Tapping a product opens the product sheet: photos, name, price, description, and the category. Before ordering opens, the button is disabled and says why: "Ordering opens Fri, Dec 18 · 3 PM".
6. **Copy link** on the booth page shares it.

**Main path: during the market**
7. On Sat, Dec 19 at 7 PM, the banner reads "Ordering is open until 10 PM. Delivery from ₱[base fee] within Davao City." The starting fee and the area come with the market data (01 §5.2), so the consumer knows roughly what delivery costs before building a basket. The exact fee depends on the distance to their address (P5). With `grabexpress` there is no starting fee (the courier quotes each trip), so the second sentence is "Delivery within Davao City. The fee depends on your address." The product sheet has a quantity stepper and **Add to basket** (P5).

**The ordering banner** (00 §4, ordering window, Asia/Manila time)

| When | Banner | Alert tone (brief §10) | Add to basket |
|---|---|---|---|
| Before the first day's opening | "Ordering opens Fri, Dec 18 · 3 PM. Browse now and order once the market opens." | `al-info` | Off |
| A market day, before the opening hour | "Ordering opens today, 3 PM." | `al-info` | Off |
| A market day, from the opening hour to the closing hour minus 60 minutes (`ORDER_CUTOFF_MINUTES`) | "Ordering is open until 10 PM. Delivery from ₱[base fee] within Davao City." | `al-ok` | On |
| After 10 PM on a day that isn't the last | "Ordering closed for today. It opens again tomorrow, 3 PM." | `al-info` | Off |
| After 10 PM on the last day, or the event is completed | "Ordering has ended for this market." | `al-info` | Off |

The banner is worked out in the browser from the event's schedule and checked again every minute (inferred: the event pages are cached for everyone, so the server can't render "now", `apps/web/src/components/public/public-event.tsx:138-139`). It uses the phone's clock, so a phone set wrong can show the wrong row near a boundary. That is acceptable here because the banner shows clock times, not a countdown, and the API checks the window again when an order is placed (P5). Countdowns use the server's time (§3.6).

**Who appears**
- Vendors with a `reserved` slot at the event, the same set as the public vendor list (flows §10, acceptance criteria), whose vendor page is available (not suspended, not deleted).
- Vendors with at least one listed product come first, by slot label. Vendors with none follow, with "No products listed yet. Find them at B-04." (proposed).
- Products that are listed and not deleted, in `sort_order`. Sold-out and food products show with their tags. The products of a vendor with **Take orders online** off show "Buy at the booth" (00 §4).

**Edge cases**
- **The event is only open to vendors:** the online page shows "This event isn't public yet" (`NotPublicView`, `public-event.tsx:332-352`). Drafts and hidden events are Not found (sitemap §3).
- **The event is a pop-up:** there's no online page and no Shop online card. Ordering from pop-ups is out of the prototype (00 §3): they have no slot assignment. The URL is Not found.
- **The organizer turned online ordering off, the venue has no map pin, or the delivery fee config is missing** (`events.ordering_enabled`, the venue's latitude and longitude, and 00 §4's "missing fee config never stops the app"; all three give `ordering.enabled: false`, 01 §5.2): the online page still lists vendors and products, every product shows "Buy at the booth", and the banner reads "Online ordering is off for this market. Buy at the booths." (`al-info`). **(screen)**
- **No vendor has listed a product:** the event page has no Shop online card. The URL shows "No products listed yet. Vendors may add some before the market." with a link back to the event (proposed).
- **The event was canceled:** the online page shows the canceled notice and no products, like the event page (`public-event.tsx:162-176`).
- **The search finds nothing:** "Nothing matches 'tote'." with **Clear search**. **(screen)**
- **A booth link for a vendor who no longer has a reserved slot here** (released, removed, or suspended): "This booth isn't at this market." with a link to the online page. **(screen)**
- **A sold-out product:** "Sold out today" badge, no Add button. Only the photo is dimmed. The name, price and badge keep full contrast (4.5:1, brief §13), and the badge carries the meaning (brief §5: never color alone).
- **A slow connection:** product photos are stored at most 800 px wide as WebP (01 §2.3), never the vendor's original upload. Tiles load lazily, each with its square space reserved (`aspect-ratio: 1`), so the page doesn't jump as photos arrive. Each vendor card shows at most 6 tiles (proposed).

**Acceptance criteria**
- **Given** an announced, visible flea market or bazaar with at least one reserved vendor who has a listed product, **when** anyone opens `/events/[slug]`, **then** the Shop online card is shown and links to `/events/[slug]/shop`. A signed-in vendor gets the same card in the vendor view.
- **Given** `/events/[slug]/shop`, **then** it lists the vendors described above with their listed products (photo, name, price, tags) and never shows phone numbers, emails or slot prices.
- **Given** the time is outside the ordering window, **then** the banner matches the table above and products can't be added. **Given** it is inside, **then** they can, and the banner names the starting delivery fee ("Delivery from ₱[base fee]", `DELIVERY_BASE_FEE`) and the delivery area.
- **Given** a category chip is picked, **then** only vendors with a product in that category show, with only those products in their row. Each chip shows its count.
- **Given** a draft or hidden event, **then** the online page and booths are Not found. **Given** an event only open to vendors, **then** they show "This event isn't public yet".
- **Given** someone opens the online page, **then** a visit to it is counted. **Given** someone opens a product sheet, **then** a product view is counted (H1, 00 §1; built in B7: the daily counts in `market_view_counts`, sent by the browser after the page renders, 01 §2.14).
- **Given** a signed-out visitor, **then** they can browse and fill a basket without an account.

---

## P4. Consumer account: sign up, phone, delivery addresses

*Consumer, phone first.*

**Goal:** an account with a mobile number and at least one pinned delivery address, so a rider can find the door.

**Main path**
1. The consumer signs up with **Shop** pre-selected (§1.1).
2. **Mobile number:** the checkout asks for it when the account has none, with the "+63" prefix box (brief §10). It saves to the account, the same field as on `/account` Personal details (`apps/web/src/components/account/account-page.tsx:117-136`). It can be changed there later.
3. **Add an address** (`/account/addresses/new`, from the checkout or from the new Delivery addresses section on `/account`):
   - **Map first**, full width, with a pin fixed in the center (Google Maps JavaScript API, 00 §4, Q16). Three ways to place it:
     - **Search:** "Search a place or street". Place Autocomplete (New) with a session token per search, limited to Davao City, asking only for the place's location (00 §4). Picking a result moves the map there.
     - **Use my location** asks the browser for the location and moves the map there. Its reported accuracy is stored with the address (`gps_accuracy_m`).
     - **Drag:** the consumer moves the map until the pin sits on their door.
   - **Without a Google Maps key** (`docs/architecture.md` §8.1) the map is MapLibre with OpenFreeMap tiles, and the pin is a marker on the map instead of fixed in the center. A **tap** on the map places it, unconfirmed. **Dragging** it, or the **arrow keys** on the focused pin (Shift moves it 10 times as far), confirms it, as does **This is my door**. **Search** is LocationIQ through the API, limited to places inside the delivery cities, and hidden when the API has no LocationIQ key. A tap or a drag clears the search box. **Use my location** and every rule below are the same.
   - **Confirm the pin.** Whatever placed it, the pin is never saved unconfirmed (00 §4): under the map, **This is my door** confirms it, and dragging the map counts as confirming. The help says "Put the pin on your door. The rider follows it." Dragging is never required (WCAG 2.5.1): a search result or **Use my location**, then **This is my door**, is enough, and the arrow keys move the map when it has focus.
   - **Barangay and city:** shown under the map as "Barangay Buhangin, Davao City", worked out from the pin (01 §5.3) and updated each time the pin settles. They can't be typed: "Wrong barangay? Move the pin." A pin outside Davao City shows "We deliver in Davao City only for now." and **Save address** is disabled.
   - **Fields below the map:**
     - Label (optional), for example "Home"
     - Recipient name (required, filled in with the account name)
     - Mobile number (required, filled in with the account's)
     - House, street and building (required)
     - Landmark (required, proposed), for example "beside the green gate, near Purok 5 chapel". Help: "What the rider can look for. Staff search it when they book."
     - Notes for the rider (optional), for example "Call when you're at the gate"
   - **Save address**. The first address becomes the default.
4. `/account` gets a **Delivery addresses** section listing each address with its label, recipient, address line and barangay, a "Default" badge on one, **Edit** and **Make default**. Its footer has **Add an address**.
5. **Edit** opens `/account/addresses/[id]`, the same form with **Delete address**.

**Edge cases**
- **The browser refuses location:** "We couldn't get your location. Search for your street, or move the map to your door." **(screen)**
- **The pin isn't in Davao City:** the barangay comes from the pin, so a pin outside every Davao City barangay (Samal, the sea) shows "We deliver in Davao City only for now." and the API refuses it (00 §4, 01 §5.3).
- **The pin and the typed address disagree:** the barangay always follows the pin. The house and street line isn't checked (inferred). The rider follows the pin, and the landmark helps.
- **The search finds nothing, or the map doesn't load:** "Nothing found in Davao City. Move the map to your door instead." When the map itself fails, the form can't be saved (§3.1). **(screen)**
- **The default address is deleted:** the newest remaining address becomes the default (proposed). When none is left, the checkout asks again.
- **An address used by an order is edited or deleted:** the order keeps its own copy (`dropoff_snapshot`, 00 §4). Deleting clears the address's personal data at once (00 §4, retention).
- **An invalid mobile number:** the same rule and message as the account's phone field (`phoneSchema`, `packages/shared/src/onboarding.ts:9`).
- **The consumer is under 18:** they can't sign up (spec §1). 00 §4 keeps this rule.
- **The consumer asks to delete their account while an order is open:** refused while an order is `placed`, `accepted` or `paid` (proposed, extending spec §1's rule).

**Acceptance criteria**
- **Given** `/signup?for=shop&next=<the checkout path, /events/lanang-holiday-flea/shop/lolas-ukay/checkout?items=..., URL-encoded>`, **then** Shop is pre-selected, and the email link signs the user in and opens that checkout.
- **Given** the email link is opened in a different browser from the one that built the basket, **then** the checkout shows the same items and quantities, read from `next` and checked again by the quote.
- **Given** a signed-out consumer on the checkout, **then** **Continue with Google** comes first, and all three choices return to the checkout with the basket.
- **Given** a signed-in user with no role who isn't an admin, **when** they log in without `next`, **then** they land on `/`.
- **Given** an address form, **when** it is saved, **then** it needs a recipient name, a Philippine mobile number, a house, street and building line, a landmark, and a confirmed pin (latitude and longitude, 6 decimals) inside a Davao City barangay. The barangay, its PSGC code, the city and the Plus Code are worked out from the pin, and `pin_source` (`gps`, `search`, `drag`), the GPS accuracy (for `gps`) and `pin_confirmed_at` are stored (00 §4). Notes are up to 300 characters, the landmark up to 120 and the label up to 30 (proposed, 01 §5.3).
- **Given** the consumer moves the pin, **then** the barangay and city shown change with it, and there is no field to type them.
- **Given** a pin set by search or **Use my location**, **then** **Save address** waits for **This is my door** or a drag.
- **Given** a user with one or more addresses, **then** exactly one is the default. **When** they tap **Make default** on another, **then** that one becomes the default and the old one stops being it.
- **Given** anyone but the owner, **then** they can't read or change an address. Vendors see the recipient's first name and mobile number and the drop-off's barangay and city, never the full address (P6). Staff see the whole drop-off on orders (P9).

---

## P5. Build a basket from one booth and place an order

*Consumer, during the market, phone first.*

**Goal:** send the booth an order for delivery, without paying yet.

**Main path**
1. On a booth page while ordering is open, the consumer opens a product, sets the quantity (1 to 20, proposed, 01 §2.8) and taps **Add to basket**. Toast: "Added to your basket."
2. A basket bar sticks to the bottom of the screen on phones: "2 items · ₱1,250 + ₱80 delivery · 6.2 km" and **Review order**. The exact fee and distance come from the quote for the consumer's default address (01 §5.4). Before there is one (signed out, or no address yet), it reads "2 items · ₱1,250 + delivery from ₱[base fee]" ("2 items · ₱1,250 + delivery" with `grabexpress`). On desktop it is a summary card in the right column. **Review order** opens the checkout with the basket in its URL (`?items=<productId>.<quantity>,...`), so log in and signup keep it (§1.1).
3. The checkout, `/events/[slug]/shop/[vendorSlug]/checkout`, needs a signed-in user (§1.1). It shows:
   - **From:** Lola's Ukay · `B-04` · Lanang Holiday Flea, Sampaguita Event Grounds.
   - **Items:** each with its photo, quantity stepper and **Remove**.
   - **Deliver to:** the default address card with **Change**, which opens a sheet with the other addresses and **Add an address**.
   - **Your mobile number**, when the account has none.
   - **Delivery fee:** "Delivery ₱80 · 6.2 km", with the help "Based on the distance from the market to your address. You pay us, and we book and pay the rider." The fee comes from the quote for the picked address (01 §5.4): the distance formula for `staff_maxim` (00 §4, Delivery fee). With `grabexpress` it is the courier's quote, locked when the order is placed (00 §4, 03), and the help reads "Fixed once you place the order. You pay us, and we book and pay the rider."
   - **Totals:** Items ₱1,250, Delivery ₱80, Total ₱1,330.
   - **How it works** (a well): "1. Lola's Ukay has 5 minutes to accept. 2. When they accept, you have 10 minutes to pay. Keep the order page open and we'll play a sound. 3. We book a rider to bring it to you. Nothing is charged until you pay."
   - **Test mode** note: "Test mode. No real money moves."
   - **Privacy notice**, beside **Place order** (no check box: the basis for sharing is the contract, 00 §4). Draft wording, for the lawyer to review: "To deliver this order, we share your name, mobile number, delivery address and map pin with the courier and the rider they assign. They use these details only to pick up and deliver this order. Privacy notice" (the last two words link to the privacy notice). Under it: "The vendor will see your first name, barangay, city and mobile number so they can prepare your order and contact you about it."
   - **Place order** (the page's one brand button, brief §3).
4. The order is placed. The consumer lands on `/orders/[id]` in the "Waiting for Lola's Ukay" state with a countdown (P6) and the line "Keep this page open. When Lola's Ukay accepts, we play a sound and you have 10 minutes to pay." The **Place order** tap also unlocks sound for the order page (browsers play sound only after a tap, 03 §8.1), so the consumer needs no extra button. The basket is cleared. The consumer gets the "Order placed" email and the vendor the "New order" email (§5).
   - Why: acceptance comes at an unknown minute, email is the only signal that reaches a phone in a pocket, and payment closes 10 minutes later. Without a sound on the open page, many orders would end `payment_expired` after the vendor set the items aside (H2, H3).

**Edge cases**
- **The consumer adds a product from another booth:** a dialog asks "Start a new basket? Your basket from Lola's Ukay will be cleared." with **Start a new basket** and **Keep my basket** (multi-booth baskets are out of scope, 00 §3).
- **Where the basket lives:** in this browser until the order is placed (proposed), and in the checkout URL from **Review order** on, so log in, signup and the email link carry it to any browser (§1.1). Another device starts empty unless it opens that link. 01 has no basket endpoint, and none is needed.
- **Ordering closes while the consumer is on the checkout:** **Place order** is refused with "Ordering closed for today at 10 PM. Your basket is kept for the next market day." The basket stays.
- **A product became unavailable** (sold out, no longer listed, deleted, or moved to "Food and drinks"): refused. The item is marked "Not available anymore" with **Remove**.
- **A price changed since it was added:** refused with "The price of Denim jacket changed from ₱450 to ₱500. Check your basket and place the order again." The basket shows the new price.
- **The address is too far from the market** (over `DELIVERY_MAX_KM`, 00 §4, Delivery fee): the address card says "Too far for delivery from this market.", no fee is shown, and **Place order** is disabled until another address is picked. The basket bar shows the same message for a default address that is too far, and **Review order** still opens the checkout so the consumer can pick another. An address outside the delivery area (the cities in `DELIVERY_AREA_CITIES`, 00 §4) shows the same message. For `grabexpress`, a quote the courier refuses (for example "Distance SLA Exceeded", 03 §7.2) shows it too.
- **The consumer picks another address:** the checkout asks for a new quote (01 §5.4), and the fee, distance and total change to that address's, for example from "Delivery ₱80 · 6.2 km" to "Delivery ₱105 · 9.8 km" (example: 50 + 7 x 7.8 = ₱104.60, rounded up). While the quote loads, the fee line reads "Working out the delivery fee" and **Place order** waits for it.
- **The consumer is this booth's vendor:** "You can't order from your own booth." (proposed).
- **The booth stops taking orders** (vendor suspended, **Take orders online** turned off, slot no longer reserved, event hidden or canceled, or the organizer turned ordering off): refused with "Lola's Ukay isn't taking orders right now." (P10).
- **The consumer taps Place order twice:** one order is created (inferred: the button is disabled while sending, and 01 makes placing safe to repeat).
- **The consumer already has an open order:** they can place another at any other booth, and at this booth once the waiting one is answered: 01 allows one waiting order per booth and 10 orders an hour (01 §5.4, proposed). See 04 §5 Q9.

**Acceptance criteria**
- **Given** the ordering window is open, every item can be ordered, and the consumer is signed in with a mobile number and a pinned address in the delivery area, **when** they tap **Place order**, **then** an `orders` row is created with status `placed` and:
  - a reference like `ORD-0042`, `event_id`, `slot_assignment_id` (the vendor's reserved assignment), `vendor_profile_id`, `consumer_user_id`
  - `order_items` with `name_snapshot`, `unit_price`, `quantity`, `line_total`
  - `subtotal`, `delivery_fee`, `commission_rate` (copied from `ORDER_COMMISSION_RATE`), `commission_amount` (rate times subtotal), and `total` (subtotal plus delivery fee), in PHP
  - `delivery_distance_km` and `delivery_fee_basis` (`formula` for `staff_maxim`, `courier_quote` for `grabexpress`), locked with the fee: a later config change never changes them (00 §4)
  - `pickup_snapshot`: the venue name, address, landmark, barangay, pin, Plus Code and Google Maps link, the ingress details, the slot labels, the shop name, and the vendor's full name and mobile number (research §5.2, option A; 01 §9.2)
  - `dropoff_snapshot`: the address fields at the time of placing, with the Plus Code and Google Maps link
  - `accept_by`: the time placed plus `ORDER_ACCEPT_MINUTES`
  - `courier_consent_at`, the time placed, recording that the privacy notice was shown (00 §4).
- **Given** the time is outside the window, **then** the order is refused with the closed message. **Given** an item can't be ordered, **then** it is refused, naming the item. **Given** a price differs from the one in the basket, **then** it is refused with the new prices.
- **Given** an address more than `DELIVERY_MAX_KM` from the venue (the distance of 00 §4, Delivery fee), **then** the checkout and the basket bar show "Too far for delivery from this market.", **Place order** is disabled, and the API refuses the order with the same message.
- **Given** the checkout, **when** the consumer picks another address, **then** a new delivery quote is fetched, the fee, distance and total shown are the new address's, and the order is placed with them.
- **Given** a signed-in consumer with an address in range, **then** the basket bar and the checkout show the exact fee and distance ("₱80 delivery · 6.2 km"). **Given** no address yet, **then** the basket bar shows "delivery from ₱[base fee]".
- **Given** an order is placed, **then** the vendor's Orders page shows it within one refresh (P6), the vendor gets "New order" and the consumer "Order placed".
- **Given** an order is placed, **then** nothing is charged. The order page shows "Not paid yet".
- **Given** the checkout, **then** the privacy notice and the vendor line show beside **Place order**, there is no consent check box, and the request carries no consent field (01 §5.4).
- **Given** the consumer placed the order with a tap on **Place order**, **then** the order page can play sound without another tap (03 §8.1).

---

## P6. Answer an order from the booth

*Vendor, on a phone at the booth during the market.*

**Goal:** see each new order at once and accept or decline it within 5 minutes.

**Main path**
1. Before the market opens, the vendor opens **Orders** (`/vendor/orders`). At the top is the **readiness strip**, one line that replaces separate banners, switches and warnings, so the vendor sees at a glance whether they will be alerted (proposed). It has three items, each an icon and a word (never color alone, brief §5):
   - **Sound:** "Sound on" or "Sound off". While it is off, the strip shows **Turn on sound** (browsers play sound only after a tap, 03 §8.1). Tapping it plays a test chime and asks "Did you hear it?" with **Yes** and **No**. **No** shows "Turn up the volume. On iPhone, also turn off silent mode." (on iPhone the silent switch is expected to mute sounds made by web pages: to verify on real phones).
   - **Screen:** a **Keep screen on** switch, using the browser's screen wake lock where the phone supports it. On: "Screen stays on", with the note "This uses more battery. Keep a charger or power bank at the booth." Not supported or refused: "Screen may sleep. If your phone sleeps, you'll only get an email."
   - **Connection:** "Connected", or "Offline" after two failed refreshes in a row (§3.6).
2. The page refreshes every 5 seconds while it is open (00 §4, base rules the prototype changes). Under the title: "Updated 7:02 PM". After 30 seconds without a successful refresh, the line turns to the warning color and reads "Last updated 7:02 PM".
3. A new order arrives:
   - The new-order chime plays: three rising tones over about 1.5 seconds, loud enough for a busy market (03 §8.1). It repeats every 30 seconds while any order waits in New (proposed). Phones that support it also vibrate (Android Chrome; iPhones are expected not to vibrate for web pages: to verify on real phones). The tab title becomes "(1) New order · Creavent".
   - A **full-screen new-order alert** covers the page, on Orders or any other `/vendor` page (00 §2, like a food-delivery partner app's new order screen, 03 §8.1). It shows "New order" with `ORD-0042`, "Answer in 4:48" (a minutes and seconds countdown from the server's time, §3.6, in the warning color under 3 minutes), the items with photos and quantities, goods ₱1,250, and "For Ana · Buhangin, Davao City". At the bottom, in the thumb zone, a large **Accept** (`btn-primary`, full width, 56 px tall) with **Decline** (`btn-secondary`) under it, 12 px apart. **Not now** at the top closes it without answering: the order waits in the inbox's New with its countdown, and the menu count and tab title keep showing it. It is announced once (§3.6).
   - A card joins **New** in the inbox: `ORD-0042`, the same countdown, the items with photos and quantities, goods ₱1,250, and "For Ana · Buhangin, Davao City". New is sorted by the earliest `accept_by`, so a new order joins at the end and the cards already on screen stay where they are.
   - The card ends with **Accept** and **Decline** in the thumb zone: Accept takes two thirds of the width, Decline one third, both 48 px tall and 12 px apart.
4. **Accept** takes one tap with no confirm step (00 §2), on the alert or on a card. The phone then shows a **full-screen "Order accepted" confirmation**: `ORD-0042`, the item list with quantities, "Set the items aside until 7:15 PM" (the expected `pay_by`, 01 §5.5), and a large **Undo** with a visible 10-second count ("Undo · 8"). The accept is sent to the server when the 10 seconds end (01 §5.5), so **Undo** needs no server step and the consumer's "Accepted" email waits until then. **Undo** returns to the new-order alert (or the card) with Accept and Decline. This is the same idea as the base's Undo announce (`docs/user-flows.md:325`). A screen kept on in a pocket or an apron can tap Accept by accident, and an undo is faster than a confirm step. When the 10 seconds end, the accept is sent and the confirmation closes to the page underneath, where the card reads "Waiting for payment. Set the items aside until 7:15 PM." This line stays on the card: it isn't a toast, because a toast would vanish before a busy vendor reads it. If the consumer takes the one extension, the line moves to "until 7:20 PM" with "The customer added time." The consumer is emailed. After `pay_by`, while Maya is still confirming a payment, the card reads "Confirming payment. Keep the items aside." (P7).
5. The consumer pays. The paid tone plays once: a single tone, different from the new-order chime, so the vendor knows nothing new is waiting. The card reads "Paid. Get it ready" with "We're booking a rider."
6. A rider is assigned. The card shows "Rider coming: Juan D. · ABC 1234" with **Call rider**.
7. The rider arrives and the vendor hands the order over. Staff (`staff_maxim`) or the courier (`grabexpress`) mark it picked up (00 §4), and the card shows "Picked up". A vendor **Handed to rider** button is an open question (04 §5 Q22).
8. The order is delivered. The card moves to **Done** as "Delivered".

**Decline**
- Tapping **Decline** opens a bottom sheet (brief §10), "Why can't you take this order?", with one choice card per reason (§4.3):
  - Out of stock
  - Just sold at the booth
  - Closing soon
  - Can't hand it over now
  - Other
- A note field follows: "Note for the customer (optional)". It is required for Other. Up to 300 characters (proposed, 01 §2.7).
- **Decline order** (`btn-danger`). The card reads "Declined" in place, then moves to **Done** (the Orders page rule below). The consumer is emailed with the reason.

**No answer**
- At `accept_by` the order becomes `expired` (a job, 01). The card moves to **Done** as "Missed. You didn't answer in time." Both sides are emailed.
- **Accept** or **Decline** after `accept_by` is refused: "Time's up for this order."

**The Orders page**
- **New** (with a count), **In progress**, and **Done**. On phones, New and In progress are one scrolling list with a heading each, so no waiting order hides behind a chip. Done is a chip of its own, newest first, with today's orders and older ones below.
- **Refreshes never move a card under the vendor's thumb.** A refresh changes a card in place: its status line, its buttons and its countdown. Cards move between New, In progress and Done only after 10 seconds without a touch on the screen, or when the vendor changes chip. A card whose buttons disappear in a refresh (for example, canceled by the customer) shows why on the card.
- **Alerts on every vendor page.** While the vendor has a market in its ordering window, or any open order, every `/vendor` page checks for new orders every 5 seconds while it is visible, and plays the chime, opens the full-screen alert and updates the title (01 §5.5, 03 §8.1). **Not now** leaves the vendor on the page they were on, so an unsaved product form isn't lost. So turning on Sold out today on Products, or checking an application, doesn't silence orders. The readiness strip is on Orders only. Sound turned on in Orders stays on while the vendor moves between vendor pages, until the page is reloaded.
- **Sold out today** in the header opens a sheet listing the vendor's listed products, each with the same switch as in P2.
- The vendor's menu shows **Orders** with the number of new orders (the side menu counts, `apps/web/src/components/layout/side-menu.tsx:36-39`).

**Edge cases**
- **Sound is off or blocked:** the strip shows "Sound off" with **Turn on sound** until the vendor taps it. After a reload, or when the phone suspends the page's sound (for example after a call or a lock), the page checks the sound again when it becomes visible and on the next tap, and shows "Sound off" if it can't resume (03 §8.1). **(screen)**
- **The phone locks or the browser goes to the background:** the page can't refresh or play sound there (inferred: browsers pause pages in the background). The browser also drops the screen wake lock while the page is hidden, so the page asks for it again each time it becomes visible (03 §8.1). The vendor still gets the "New order" email. The strip's screen item says so. **(screen)**
- **The connection drops:** after two failed refreshes in a row, a warning bar says "Can't reach Creavent. Check your connection. Orders may be waiting." and the strip shows "Offline". One failed refresh shows nothing, so a flaky connection doesn't make the bar flicker. The page keeps trying. **(screen)**
- **The consumer cancels while the vendor is looking:** the card changes in place to "Canceled by the customer", and its buttons go. An open new-order alert for it closes. If the vendor had already tapped Accept and the 10 seconds run out, the accept is refused and the confirmation shows "This order was just canceled." with **Close**. Each status change is guarded by the expected status (`docs/architecture.md:91-97`, research §1.4).
- **Two orders want the last item:** the vendor accepts one and declines the other with "Out of stock" or "Just sold at the booth" (P10).
- **Only part of an order is available:** there's no partial accept (00 §4 has no per-item status). The vendor declines with a note, for example "Only the blue one is left. Order it again."
- **The vendor accepted by mistake:** within 10 seconds, **Undo** on the full-screen confirmation (main path, step 4). Nothing reached the server or the consumer.
- **The vendor needs to reach the customer about the order** (a question about an item, a problem before pickup): the vendor order page shows "For Ana, Buhangin, Davao City" with the mobile number and **Call Ana** (a `tel:` link) (00 §2). The number isn't on the card or the alert, so a call is never one slip away from Accept.
- **The vendor accepted and then can't hand the order over:** before payment, the vendor taps **Cancel order** on the order page and gives a reason (00 §4). The sheet offers quick picks that fill the reason: "Accepted by mistake", "It sold at the booth", "Other" (write a reason). The order becomes `canceled` and the consumer is emailed with the reason. Once paid, it can't be canceled: staff close it (P9).
- **The vendor's role is suspended:** they can't accept or decline (spec §2.1). The system cancels their `placed` and `accepted` orders (00 §4, P10).
- **Several new orders:** the one with the earliest `accept_by` comes first. The alert shows one order at a time with "1 of 2"; answering it shows the next. **Not now** closes it for all of them, and only an order the page hasn't seen before opens it again. The chime still repeats every 30 seconds while any order waits.

**Acceptance criteria**
- **Given** a `placed` order, a vendor whose role isn't suspended, and a time before `accept_by`, **when** the vendor taps **Accept** (on the alert or a card), **then** the full-screen "Order accepted" confirmation shows the items, "Set the items aside until 7:15 PM" and **Undo** with a visible 10-second count. **When** they don't tap **Undo** within 10 seconds, **then** the accept is sent, the confirmation closes, the order is `accepted`, `pay_by` is the time accepted plus `ORDER_PAY_MINUTES`, and the consumer gets "Accepted".
- **Given** the vendor tapped **Accept**, **when** they tap **Undo** within 10 seconds, **then** no request is sent, the order stays `placed`, and the alert or card shows Accept and Decline again.
- **Given** the vendor tapped **Accept**, **when** the page is about to be hidden (the phone locks, the tab changes, `pagehide`), or `accept_by` is less than 15 seconds away, **then** the accept is sent at once, without waiting for the 10 seconds.
- **Given** an accepted order, **then** its card says "Set the items aside until 7:15 PM." (or the extended time) until it is paid or ends, and no toast carries that instruction.
- **Given** a new order arrives while a `/vendor` page is open and visible, **then** the full-screen alert opens over it with the summary, the items, the total, the 5-minute countdown, **Accept**, **Decline** and **Not now**, it takes focus and returns it when closed (§3.6), and with reduced motion it appears and leaves with a fade only (§3.7). **When** the vendor taps **Not now**, **then** no request is sent, the order waits in New, and the alert opens again only for an order the page hasn't seen.
- **Given** **Decline**, **then** a reason is required, and a note too when the reason is `other`. The order becomes `declined` with `decline_reason` and `decline_note`, and the consumer gets "Declined".
- **Given** `accept_by` has passed, **then** Accept and Decline are refused, and the order becomes `expired` with an email to each side.
- **Given** a `placed` or `accepted` order, **when** the vendor taps **Cancel order** with a reason, **then** it becomes `canceled` with `cancel_reason`, and the consumer is emailed. **Given** a `paid` order, **then** the vendor has no Cancel order.
- **Given** the Orders page is open and visible, **then** it refreshes every 5 seconds and when the tab regains focus. **Given** sound is on, **when** a `placed` order the page hasn't seen before arrives, **then** the new-order chime plays, and again every 30 seconds while any order waits in New (proposed), the phone vibrates where the browser supports it, the full-screen alert opens, and the title shows the number of new orders. **When** an order becomes `paid`, **then** the paid tone plays once.
- **Given** any `/vendor` page is open and visible, and the vendor has a market in its ordering window or an open order (`orderingNow` or `openCount`, 01 §5.5), **then** that page also checks every 5 seconds and gives the same chime, full-screen alert and title for a new order.
- **Given** the vendor taps **Turn on sound**, **then** the test chime plays and "Did you hear it?" asks for **Yes** or **No**. **No** shows the volume and silent mode hint.
- **Given** **Keep screen on** is on, **when** the page becomes visible again, **then** it asks for the screen wake lock again. **Given** the browser refuses or lacks it, **then** the strip reads "Screen may sleep".
- **Given** a refresh changes an order on screen, **then** its card changes in place, and cards move between sections only after 10 seconds without a touch or when the vendor changes chip.
- **Given** any order, **then** the vendor sees the recipient's first name, the drop-off barangay and city, and, on the order page, the mobile number with **Call** (Glenn, 2026-11-29), never the full address.
- **Given** anyone but the order's vendor, **then** the order is Not found on vendor pages.

---

## P7. Pay after acceptance

*Consumer, right after the vendor accepts.*

**Goal:** pay the goods and delivery within 10 minutes, with one 5-minute extension if needed, so the order goes ahead (00 §4, payment window).

**Main path**
1. The consumer gets "Lola's Ukay accepted ORD-0042: pay by 7:15 PM", and their open order page changes to the pay state within one refresh. It plays the accepted chime once (two tones, 03 §8.1), announces "Lola's Ukay accepted your order. Pay by 7:15 PM." (§3.6), and the tab title becomes "(1) Pay for ORD-0042 · Creavent", so a tab in the background shows the change when the consumer looks. The pay state shows:
   - "Lola's Ukay accepted your order. Pay ₱1,330 by 7:15 PM to confirm it."
   - The countdown, plain (00 §4): "9:48 left" in minutes and seconds to the server's `pay_by` (§3.6), and the clock time in words: "Items go back to the booth at 7:15 PM." No colours that urge, no pulsing, no "hurry".
   - An alert (`al-warn`): "Test mode: no real money moves. Pay with Maya's test cards or test wallet. Never scan a payment QR code with a real banking app, and don't use Google Pay with a real card." (03 §2.6)
   - **Pay ₱1,330** (brand) and, below it, **Cancel order** (`btn-danger-ghost`).
2. **The one extension** (00 §4). In the final minute, the pay state adds "Need 5 more minutes?" with **Add 5 minutes** (`btn-secondary`). It stays usable until `pay_by`, a full minute, well over the 20 seconds WCAG 2.2.1 asks for. Tapping it calls `POST /api/orders/:id/extend-payment` (01 §5.4): `pay_by` moves to 7:20 PM, the countdown and "Items go back to the booth at 7:20 PM." update, and the line "You added 5 minutes. You can't add more." replaces the offer. It works once per order. The vendor's card shows the new time (P6).
3. **Pay ₱1,330** opens Maya's sandbox checkout: it calls `POST /api/orders/:id/pay` (01 §5.4), which makes the checkout (or reuses an open one), and the page goes to its URL (00 §4, 03 §2.3). While it waits, the button reads "Opening Maya…".
4. Back on `/orders/[id]` (Maya adds `?payment=success`, `failure` or `cancel`), the page says "Checking your payment…" and asks the API to check with Maya every 5 seconds until it is paid or didn't go through (00 F6, 03 §2.4.6).
5. Paid: "Paid. We're booking a rider." A receipt row reads "Paid ₱1,330 · GCash (test) · Sat, Dec 19 · 7:09 PM". The "Payment received" email follows.

**Edge cases**
- **The payment fails at Maya, or the consumer taps Back to Merchant:** Maya ends that checkout for good (03 §2.3). The order stays `accepted`, the payment is `failed`, and the page says "Your payment didn't go through. Nothing was charged. You can try again until 7:15 PM." with **Try again**, which opens a new checkout. **(screen)**
- **Maya can't be reached when the consumer taps Pay:** "We couldn't reach Maya, our test payment provider. Try again in a moment." The order ends at `pay_by` as usual if they never pay.
- **The consumer leaves Maya's page another way (the browser's back):** they return to the pay state, and Pay opens the same checkout while Maya still takes payment on it.
- **`pay_by` passes while Maya is still authenticating or processing a payment:** the items are never released mid-payment (00 §4). The order stays `accepted`, the Pay button and the extension go, and the page says "Confirming payment…" with "Your items are still held. We'll update this page when Maya confirms." It ends as paid when Maya confirms, or as "Time to pay ran out" once the attempt has failed (01 §6, 03 §2.5). The same "Confirming payment…" shows in the 2 minutes after `pay_by` before the expiry job runs, and whenever Maya is authenticating a payment.
- **`pay_by` passes with no payment:** the order becomes `payment_expired`. The page says "Time to pay ran out. Nothing was charged. Lola's Ukay has been told." with **Back to Lola's Ukay** while ordering is open. Both sides are emailed. The Pay button disappears at `pay_by`.
- **The consumer taps Add 5 minutes in the last seconds and it arrives after `pay_by`:** refused, and the page shows "Confirming payment…" as above. **(screen)**
- **Maya is slow to confirm:** after one minute of "Checking your payment…", the page adds "This is taking longer than usual. We'll email you when it's confirmed." (proposed). **(screen)**
- **A payment is confirmed after `pay_by`:** the order stays `payment_expired`, the payment is recorded as `paid`, and staff are alerted (00 §4). Staff see "Paid after time ran out" on the order (P9), handle the refund outside the prototype, and mark the payment `refunded`.
- **The consumer cancels before paying:** **Cancel order** asks "Cancel ORD-0042? Lola's Ukay will be told." The order becomes `canceled`. The vendor is emailed.
- **The event is hidden or canceled, or the vendor suspended, before payment:** the system cancels the order (00 §4). The page says "Lola's Ukay can't take this order anymore, so it was canceled. Nothing was charged." (P10).

**Acceptance criteria**
- **Given** an `accepted` order before `pay_by`, **when** the consumer taps Pay, **then** a test checkout is created for the order's total (03) and the consumer is sent to it.
- **Given** Maya confirms the payment (the consumer's check, the every-minute job or a webhook) before the order ends, with the order's amount and currency, **then** the order becomes `paid`, its `order_payments` row becomes `paid` with the method, a delivery is created as `pending` with the provider in `DELIVERY_PROVIDER` (B6), and both sides get their emails.
- **Given** Maya says the current checkout failed or was cancelled before `pay_by`, **then** the page shows "Your payment didn't go through" with **Try again**, and **Try again** opens a new checkout for the same total.
- **Given** `pay_by` passes with no payment, **then** the order becomes `payment_expired`, the payment `expired`, and both sides are emailed.
- **Given** `pay_by` passes while Maya is authenticating or processing a payment, **then** the order stays `accepted`, the page and the vendor's card say "Confirming payment", and the order ends `paid` or `payment_expired` only once Maya settles it.
- **Given** an `accepted` order in its final minute that was never extended, **then** "Need 5 more minutes?" with **Add 5 minutes** shows until `pay_by`. **When** the consumer taps it, **then** `pay_by` moves by `ORDER_PAY_EXTENSION_MINUTES`, `pay_extended_at` is set, the countdown and "Items go back to the booth at …" update, and the offer never shows again for that order. Before the final minute, or after `pay_by`, it isn't offered and the API refuses it.
- **Given** the pay state, **then** the countdown shows minutes and seconds to the server's `pay_by` and the clock time in words ("Items go back to the booth at 7:15 PM.").
- **Given** the order page is open and visible with sound unlocked (the **Place order** tap, or **Turn on sound** after a reload), **when** a refresh first shows the order `accepted`, **then** the accepted chime plays once, the status region announces it, and the tab title becomes "(1) Pay for ORD-0042 · Creavent". **Given** sound isn't unlocked, **then** the waiting panel shows **Turn on sound**.
- **Given** `PAYMENTS_MODE` is `test` (00 §4), **then** every pay screen and every email about payment says "Test mode".
- **Given** a `placed` or `accepted` order, **then** the consumer can cancel it. **Given** a `paid` order, **then** cancel is refused with "Paid orders can't be canceled here. Email us at [support email]."

---

## P8. Delivery: booking, tracking, delivered or failed

*Consumer watches. Staff or the courier act (P9). The vendor hands over (P6).*

**Goal:** the consumer knows where the order is, and who to expect, until it arrives.

**Main path**
1. The order is paid, and its delivery is created as `pending` (01, 03):
   - With `test_courier` (the default since B8, 00 §4 `DELIVERY_PROVIDER`), it books itself at once and moves on its own: rider assigned, picked up, delivered, a step about every minute (03 §3.8). Nobody at Creavent touches it unless it needs a person.
   - With `staff_maxim`, it goes from `pending` straight to `needs_staff`, and staff claim it and book it by hand (P9).
   - With `grabexpress` (sandbox), it goes `pending` → `booking`: the API books it and webhooks update it (03). Anything it can't finish goes to `needs_staff`.
2. The consumer's order page shows progress steps (brief §10, `.steps`): Placed, Accepted, Paid, Rider assigned, On the way, Delivered. They are vertical on phones and horizontal on desktop. An order that ended without delivery (declined, no answer, canceled, not paid in time, not delivered) hides the steps: its status panel says what happened (§3.5).
3. When a rider is assigned, a **Your rider** card shows the name, the plate, **Call rider** (a `tel:` link), and **Track on map** when the delivery has a tracking link.
4. Picked up: "On the way to you".
5. Delivered: "Delivered at 7:48 PM." The order becomes `completed`. Both sides are emailed.

**What differs by provider** (the aim is nothing):

| | `staff_maxim` | `grabexpress` (sandbox) |
|---|---|---|
| Labels and steps | Same | Same |
| Rider details | Appear when staff type them (P9), so they may lag a few minutes (inferred) | Come from the courier's webhook (03) |
| Track on map | Not shown: no recipient tracking link was found for Maxim (research §2) | Shown when the courier gives a link (research §3: a tracking webhook) |
| Messages from the courier | Maxim notifies the phone number given for "someone else" (research §2), so the consumer may also get Maxim texts (inferred) | None known |

`test_courier` reads like `grabexpress` here: its rider ("Test Rider", `TEST 001`, a number that rings no one) comes from the courier, and it has no Track on map. The consumer never sees which provider it is (acceptance below).

`maxim_business` is reserved (00 §4: an enum value and an interface stub only), so it has no screens.

**Edge cases**
- **The courier finds no rider, or the booking breaks:** the delivery goes to `needs_staff`. The consumer keeps seeing "Paid, booking a rider" while staff retry (P9).
- **The delivery is canceled or handed to staff after a rider was assigned:** the consumer sees "Delivery problem. We're on it." until staff rebook (a new delivery row, 00 §4) or close the order. **(screen)**
- **The rider can't reach the consumer at the door:** the rider calls the recipient's number. When staff can't sort it out, they close the order as failed (P9).
- **Staff close the order as failed:** the page says "We couldn't deliver this order." with the reason staff chose, and "This was a test payment, so no money moved." Both sides are emailed.

**Acceptance criteria**
- **Given** a `paid` order, **then** the consumer never sees the provider name, `needs_staff`, the booking reference or the fare (proposed).
- **Given** the order page is open and the order isn't finished, **then** it refreshes every 10 seconds (proposed) and when the tab regains focus.
- **Given** an order that ended without delivery, **then** the progress steps are hidden and the status panel gives the reason (§3.5).
- **Given** the delivery becomes `rider_assigned`, **then** the consumer's page shows the rider's name, plate and Call rider within one refresh, and the consumer gets "Your rider".
- **Given** the delivery becomes `delivered`, **then** the order becomes `completed` and both sides get "Delivered".

---

## P9. Staff: delivery console, all orders, closing a failed order

*Staff on duty during market hours, phone or laptop.*

**Goal:** book every `staff_maxim` delivery, and every courier delivery handed to staff (the test courier, GrabExpress), in Maxim by hand, keep the consumer and vendor informed, and close deliveries that can't be done.

**A courier's delivery (B8, `test_courier`; designs in `designs/b8-automatic-booking.md`):**
- While the courier has it, it is in **In progress** with its status, the rider and the "Test courier" tag. Its page has no copy blocks and no staff steps: "The test courier books and moves this delivery on its own. Nothing to do unless it comes back to Needs staff." The booking card says "Courier reference".
- When it needs a person (no rider found, three failed tries, an interrupted booking), it joins **Needs staff** with the courier's reason on its card (not "Sent back"), and staff get the `needs_staff` alert. Its page offers **Book it by hand instead** (the primary button) and **Close as failed** apart from it. Book it by hand instead ends the courier's delivery as canceled and opens the new Maxim delivery's page, where the steps below apply. No one is emailed. Once the rider has the order, the page says "The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive." and offers only Close as failed.

**Main path**
1. Staff open **Deliveries** (`/admin/deliveries`). The admin menu shows how many need staff. **Turn on sound** works as on the vendor's Orders page (P6). The page refreshes every 5 seconds (proposed).
2. The **Needs staff** tab lists one card per delivery in `needs_staff`, the earliest paid first:
   - `ORD-0042`, "Paid 2 min ago" (warning after 5 minutes, proposed)
   - Lola's Ukay · `B-04` · Lanang Holiday Flea
   - "To Buhangin"
   - a provider tag: "Maxim, by staff" or "GrabExpress (sandbox)"
   - for a GrabExpress handoff, the reason from `last_error`, for example "No rider found after 3 tries"
   - **Take this delivery**.
3. **Take this delivery** claims it (`claimed_by_user_id` and `claimed_at`, 00 §4) and writes a `delivery_events` entry. Other staff see "Glenn is booking this · 1 min ago", and the button becomes **Take over** (proposed). **Take over** asks first: "Glenn took this 1 min ago. Take over only if Glenn isn't booking it." with **Take over** and **Keep Glenn's claim**. Only the claimer can save the booking.
4. The card opens `/admin/orders/[id]` with the delivery panel first. It is designed **phone first**: the named staff member who holds Troika's Maxim account (00 §4) books every delivery on their own phone (03 §4.5), switching between this page and the Maxim app, and text copied on a laptop can't be pasted on that phone. The copy blocks are numbered in the order Maxim's booking form asks for them (to confirm with the first test booking, 04 §5), each line with a **Copy** button and each block with **Copy block**:
   1. **Pickup**, one block per leg as 00 §4 (staff handoff) lists it: the vendor's name and mobile number, the venue's landmark, the venue name and address, barangay and city, the pin coordinates, the Plus Code and the Google Maps link, plus "Booth B-04, Lola's Ukay" and the entry instructions (from `pickup_snapshot`, 03 §4.2).
   2. **Drop-off**, the same fields: the recipient's name and mobile number, the landmark, the address line, barangay and city, the pin coordinates, the Plus Code, the Google Maps link, and the notes for the rider (from `dropoff_snapshot`).
   - Each of the two blocks also has **Copy coordinates** and **Open map** (the Google Maps link, in a new tab).
   3. **Recipient phone:** the number Maxim notifies for "someone else" (research §2).
   4. **Driver note:** one text for Maxim's comment field with the booth, the vendor's contact, the items and the recipient (03 §4.2), so most of the booking is one paste.
   - Below them, **Parcel:** "2 items: clothing. Value ₱1,250. Order ORD-0042."
   - **Copy formats:** phone numbers copy as digits only, with no spaces (shown with spaces, copied as "09000000001"; the form Maxim accepts is to confirm with the first test booking). Pins copy as "latitude, longitude".
   - **Copied state:** a tapped **Copy** turns into "Copied" with a check, is announced ("Copied the recipient phone", §3.6), and stays checked for this delivery on this phone, so after switching apps staff see where they left off. It is a per-phone convenience kept in the browser, not a record.
5. The account holder books it in Maxim as an order "for someone else", entering the recipient's phone number (research §2). For each leg they search the landmark in Maxim, match Maxim's pin to the one on **Open map**, and paste the block into Maxim's comment field (00 §4). No evidence was found that Maxim takes pasted coordinates, map links or Plus Codes (00 §4); one test booking settles it (04 §5 Q27). Maxim has no separate pickup contact (research §2, not found), so the driver note carries the booth, slot and vendor's number (inferred).
6. Back in the panel, staff enter the **Booking reference** (`external_ref`) and the **Fare** (`fare_amount`), with an optional screenshot, then tap **Save booking**. The delivery becomes `booked`.
7. When Maxim assigns a rider, staff enter the rider's name, mobile number and plate, and a tracking link if there is one, then tap **Save rider**. The delivery becomes `rider_assigned`. The consumer and vendor see the rider within one refresh and get emails.
8. **Mark picked up** when Maxim shows the rider has the order. Then **Mark delivered** when Maxim shows the trip finished. The delivery becomes `delivered` and the order `completed`.
9. **One next action at a time.** The panel shows only the next status action as the primary button (`btn-primary`: **Save booking**, then **Save rider**, then **Mark picked up**, then **Mark delivered**). Corrections ("Edit booking", "Edit rider") are `btn-secondary`. **Close as failed** and **Cancel delivery** sit apart at the end of the panel, as `btn-danger-ghost`, so they are never next to the button staff tap most.

**All orders** (`/admin/orders`):
- Status chips with counts: All, Placed, Accepted, Paid, Completed, Problems (deliveries in `needs_staff` or `failed`), and Ended (declined, expired, payment expired, canceled, failed).
- An event filter, and a search by reference, shop, or the consumer's name or email.
- Each row shows the reference, the time placed, the event, the shop and slot, the consumer, the total, and three badges: order, payment and delivery (§4.2). A row opens `/admin/orders/[id]`.

**The order page for staff** (`/admin/orders/[id]`) shows:
- the delivery panel, with every staff action
- the order: items, totals, the commission (rate and amount), and the timers, with **Cancel order** (a reason is required) while it is `placed` or `accepted` (00 §4)
- the payment record
- the people: the consumer's name, email and mobile number, and the vendor's name and mobile number
- the history: every status change with its time and who made it, and every `delivery_events` entry with its payload and files.

**Close as failed**
- Available on a paid order whose delivery isn't delivered. **Close as failed** (`btn-danger`) opens a dialog asking for a reason (required). Quick picks: "No rider found", "Rider couldn't find the booth", "Customer not reachable", "Not handed over", "Other". The note is free text.
- It ends the active delivery as `failed`, then closes the order as `failed` (00 §4; the two status changes of 01 §3.4 and §3.2), and emails both sides.
- Once staff have handled the refund outside the prototype, they mark the payment `refunded` (00 §4: a record only, no money moves).

**Edge cases**
- **GrabExpress hands a delivery to staff:** the card shows the courier's error. Staff end the GrabExpress delivery as `canceled` (or `failed`) and rebook with `staff_maxim`, which makes a new delivery row (00 §4, 01 §5.7). They then book Maxim by hand.
- **Two staff open the same delivery:** "Glenn is booking this" warns the second, and the claim refuses their actions (01 §3.4). A save is refused when the status changed since the page loaded: "This delivery changed. Reload to see the latest." (the status guard rule, `docs/architecture.md:91-97`).
- **Staff mistype the rider's details:** they can edit the booking and rider fields until the delivery is delivered (the `edit` action, 01 §5.7). Each edit is logged in `delivery_events`.
- **No staff are on duty:** deliveries wait in `needs_staff`, and the consumer sees "Paid, booking a rider". This shows up in H4 (00 §1). See 04 §5 Q19.
- **The rider can't find the booth:** the rider calls the person who booked, which is the staff member who holds Troika's Maxim account (00 §4; inferred from research §2: only the booking customer sees the in-app map). Staff call the vendor using the pickup block. The vendor can also call the rider from the order card (P6).
- **A payment arrived after the order expired:** the order page shows "Paid after time ran out" (`al-warn`). Staff handle the refund outside the prototype and mark the payment `refunded` (00 §4, 03 §2.8).
- **The vendor was suspended, or the event hidden, after payment:** the order page shows an alert naming it. Staff decide whether to deliver or close as failed (P10).

**Acceptance criteria**
- **Given** a user who isn't an admin opens `/admin/deliveries` or `/admin/orders`, **then** they are sent to their home page (`session-gate.tsx:14`).
- **Given** deliveries in `needs_staff`, **then** the Needs staff tab lists them, the earliest paid first, and refreshes every 5 seconds. **Given** sound is on, **when** a new one arrives, **then** the chime plays.
- **Given** a delivery claimed by another staff member, **when** a staff member taps **Take over**, **then** the confirm names the claimer and the claim's age, and only **Take over** in it changes the claim.
- **Given** a staff member taps **Copy**, **then** the value is copied in its copy format (phone numbers as digits only), the button reads "Copied" with a check, and it stays checked for that delivery on that phone after a reload.
- **Given** **Save booking**, **then** a booking reference is required, the delivery moves from `needs_staff` to `booked`, and a `delivery_events` entry records the staff user, the time and the values.
- **Given** **Save rider**, **then** the rider's name and a Philippine mobile number are required, the plate is optional, a tracking link must be an `https` address, and the delivery becomes `rider_assigned`.
- **Given** any staff action, **when** the status changed since the page loaded, **then** it is refused.
- **Given** **Close as failed** with a reason on a paid order, **then** the delivery and the order become `failed`, the reason is logged, and both sides are emailed.
- **Given** `/admin/orders`, **then** the chips, the event filter and the search combine, and every row shows the three badges.

---

## P10. Cancellations and edge cases

*Everyone. Each case says what the consumer, the vendor and staff see.*

**Goal:** no order is left stuck, and nobody pays for something that can't be delivered.

**Cases**
1. **The consumer cancels before the vendor answers:** `placed` → `canceled` (00 §4). The vendor's card moves to Done as "Canceled by the customer", and the vendor is emailed. Nothing was charged.
2. **The consumer cancels before paying:** `accepted` → `canceled`. The vendor's card says "Canceled by the customer. Put the items back.", and the vendor is emailed.
3. **The vendor's role is suspended mid-order** (spec §2.1, 00 §4):
   - The booth leaves the online page, and new orders are refused.
   - The system cancels `placed` and `accepted` orders, with the reason "The vendor is unavailable" (01 §3.2). Both sides are emailed, and nothing was charged.
   - `paid` orders: staff see an alert and decide (P9).
4. **The event is hidden mid-market** (00 §4):
   - The online page and booths become Not found (sitemap §3: hidden events), and new orders are refused (00 §4: ordering needs an event that isn't hidden).
   - Nothing else about a hidden event can change (decision R2, spec §2.1), but the system cancels its `placed` and `accepted` orders (00 §4).
   - `paid` orders: staff decide.
   - The consumer's own order page stays readable.
5. **The event is canceled mid-market** (00 §4):
   - It is no longer `announced`, so the window closes (00 §4), and the online page shows the canceled notice.
   - The system cancels `placed` and `accepted` orders (00 §4).
   - `paid` orders: staff decide.
6. **The market day ends with open orders:**
   - With the prototype values, the last order is placed at closing minus 60 minutes. The vendor answers within 5 and the consumer pays within 10 (15 with the one extension), so the courier is booked within 15 minutes (20 at most) and every timer ends at least 40 minutes before closing, which leaves room for a rider to reach the booth (00 §4 config).
   - A paid order can still need a pickup close to closing. In the last 60 minutes (after the cutoff), the vendor's paid cards say "Wait for the rider before you pack up." (proposed).
   - No closing-time job is needed: with these values the `expire-orders` job (01 §6) ends every `accept_by` and `pay_by` before closing. The `orders-end-of-day` job (01 §6) hands deliveries still active after midnight to staff.
7. **A product's price changes after the order:** the order keeps `unit_price` (00 §4). The consumer, vendor and staff all see the order's price. Only new baskets see the new price (P5).
8. **Two orders for the last item:** there is no stock count (00 §4 `products` has none). Both orders reach the vendor, who accepts one and declines the other with "Out of stock" or "Just sold at the booth", then turns on Sold out today (P2).
9. **The address is far away or not in Davao City:** an address must be in a city in `DELIVERY_AREA_CITIES` (00 §4, P4), and within `DELIVERY_MAX_KM` of the venue (00 §4, Delivery fee). A farther address shows "Too far for delivery from this market." and stops **Place order** (P5). For `grabexpress`, a quote the courier refuses also stops **Place order** (P5, 03 §7.2).
10. **The courier finds no rider:**
    - With `grabexpress`, the delivery goes to `needs_staff` (03).
    - With `staff_maxim`, staff keep trying in Maxim. When they give up, they **Close as failed** with "No rider found" (P9).
    - The consumer sees "Paid, booking a rider", then "We couldn't deliver this order".
11. **The rider can't find the booth:**
    - The pickup details include the slot, the entry instructions and the venue pin (`pickup_snapshot`).
    - The rider calls the person who booked. Staff call the vendor (P9).
    - The vendor sees the rider's name, plate and number and can call them (P6).
12. **The vendor is removed from the event, or releases the slot, mid-market:** the assignment is no longer `reserved`, so new orders are refused (00 §4). 00 §4 doesn't list this as a system cancel: 01 refuses to accept a `placed` order once the assignment isn't `reserved`, so it expires, and an `accepted` order can still be paid. Whether the system should cancel them as in case 3 is 04 §5 Q23 (proposed: yes).
13. **The consumer orders from their own booth:** refused (P5).

**Acceptance criteria**
- **Given** a `placed` or `accepted` order, **when** the consumer cancels, **then** it becomes `canceled`, and the vendor is emailed and sees "Canceled by the customer".
- **Given** a vendor whose role is suspended, an event that is hidden or canceled, or an assignment that is no longer `reserved`, **when** anyone tries to place a new order at that booth, **then** it is refused, and the booth is gone from the online page. The same refusal applies when the vendor's **Take orders online** or the organizer's ordering switch is off (00 §4).
- **Given** a vendor whose role is suspended, or an event that is hidden or canceled, **then** the system cancels its `placed` and `accepted` orders, and both sides are emailed (00 §4).
- **Given** a `paid` order in one of those cases, **then** it isn't canceled: staff see an alert and decide (P9).
- **Given** the closing time of a market day, **then** no order of that event is still `placed` or `accepted`.
- **Given** two `placed` orders for a product with one left, **then** the vendor can accept one and decline the other with a reason.

---

## 3. Pages

### 3.1 New and changed routes

The loading state everywhere is the existing pattern, "Loading…" as a status line (`apps/web/src/components/applications/vendor-dashboard.tsx:28`), except the public market pages and Shop today, which stream in from the server and show a placeholder in the page's own shape instead (`MarketSkeleton`, `ShopTodaySkeleton`; the "Loading…" text stays for screen readers). The error state is a danger alert, "We couldn't load your orders. Refresh to try again." (as at `vendor-dashboard.tsx:27`). Pages that refresh on their own also show the "Can't reach Creavent" warning bar after two failed refreshes in a row (P6, §3.6). "Not found" is the existing view (`apps/web/src/components/public/not-found-view.tsx`).

| Route | New or changed | Who can open it | Purpose | Main components (brief §10) | Empty | Loading and error |
|---|---|---|---|---|---|---|
| `/` | Changed | Everyone | A "Shop online" tag (nodot, `b-info`) on cards of announced markets where at least one vendor has listed products (proposed) | Badge | n/a | Unchanged |
| `/events/[slug]` | Changed | As today (sitemap §3) | Shop online card (public and vendor view). Price privacy in the vendor view (P1) | Card, `btn-brand` | No card without listed products | Unchanged |
| `/events/[slug]/shop` | New | Everyone, for an announced, visible flea market or bazaar | The market's online page (P3) | Date stamp, alert (ordering banner), chips, search, vendor cards, product tiles, avatar | "No products listed yet. Vendors may add some before the market." | The placeholder above. Not public, canceled and Not found views as on the event page |
| `/events/[slug]/shop/[vendorSlug]` | New | Everyone, while the vendor has a reserved slot here | A booth: products, product sheet, basket (P3, P5) | Avatar, product grid, sheet (phone) or dialog (desktop), sticky action bar, stepper, toast | "Lola's Ukay hasn't listed products yet. Find them at B-04." | The placeholder above (the booth version). "This booth isn't at this market." |
| `/events/[slug]/shop/[vendorSlug]/checkout` | New | Signed-in users (session gate with no area) | Review the basket, address, phone, the privacy notice, place the order (P5) | Key-value list, address card, sheet, field, well, alert, `btn-brand` | Empty basket: "Your basket is empty." with **Back to Lola's Ukay** | Pattern above |
| `/orders` | New | Signed-in users | The consumer's orders, newest first, open ones on top (P7, P8) | Cards, badges | "No orders yet. Find a market to shop." with **See upcoming events** | Pattern above |
| `/orders/[id]` | New | The consumer who placed it (others get Not found) | One order: wait, pay, track, cancel, receipt (P6 to P8) | Steps, alert, rider card, key-value list, `btn-brand`, dialog | n/a | Pattern above, plus "Checking your payment…" |
| `/account` | Changed | Signed-in users | New **Delivery addresses** section (P4) | Section, cards, badge | "No delivery addresses yet." with **Add an address** | Unchanged |
| `/account/addresses/new`, `/account/addresses/[id]` | New | The address's owner | Add or edit an address with a map pin (P4) | Map, search, field, input with "+63" box, select, `btn-danger-ghost` (delete) | n/a | Location errors (P4). Map fails to load: "The map didn't load. Check your connection and try again." |
| `/signup` | Changed | Signed out | Third choice **Shop**, `for=shop` and `next` (§1.1) | Segmented choice | n/a | Unchanged |
| `/verify-email`, `/login` | Changed | Signed out | Go to `next` or `homePath`, and `/` for users with no role (§1.1) | n/a | n/a | Unchanged |
| `/vendor` | Changed | Vendor role | New orders in Needs your action. A nudge to add products when the vendor has a confirmed slot at an upcoming market and no products. Links to Products and Pop-ups on phones | Existing cards, button | Unchanged | Unchanged |
| `/vendor/products` | New | Vendor role (read-only when suspended) | The catalog and the **Take orders online** switch (P2) | Cards (phone), table (desktop), switch, badges, buttons | First-visit empty state (P2) | Pattern above |
| `/vendor/products/new`, `/vendor/products/[id]` | New | The product's vendor | Add or edit a product (P2) | Drop zone with camera, field, input with "₱" box, select, textarea, dialog (delete) | n/a | Pattern above |
| `/vendor/orders` | New | Vendor role | The live order inbox (P6) | Readiness strip (sound, screen switch, connection), full-screen new-order alert and "Order accepted" confirmation, headed sections with counts and a Done chip, order cards, countdown, sheet (decline, sold out today, cancel), alert | New: "No new orders." While a market of theirs is ordering: "Ordering is open at Lanang Holiday Flea until 10 PM. New orders show here." No products: "Add products so customers can order from your booth." with **Add a product** | Pattern above, plus the warning bar |
| `/vendor/orders/[id]` | New | The order's vendor | One order: answer, payment, rider, the customer's first name and number with Call, cancel with a reason (before payment), money breakdown, history (P6, P8) | Key-value list, countdown, sheet, rider card, `tel:` link, `btn-primary`, `btn-danger` | n/a | Pattern above |
| `/vendor/events` | Changed | Vendor role | "Price shared after approval" in the fee spot (P1) | Unchanged | Unchanged | Unchanged |
| `/vendor/events/[slug]/apply` | Changed | Vendor role | No prices or total for unapproved vendors (P1) | Unchanged | Unchanged | Unchanged |
| `/vendor/profile` | Changed | Vendor role | Rows linking to Products and Pop-ups, for phones (§3.4) | List rows | n/a | Unchanged |
| `/organizer/events/[id]` | Changed | The event's organizer | Slots tab: **Who sees slot prices** (P1). An **Online ordering** switch, on by default (`events.ordering_enabled`, 00 §4), with the note "Ordering also needs the venue's map pin." | Panel, choice cards, switch | n/a | Unchanged |
| `/admin` | Changed | Admins | A "Deliveries need staff" stat (the `Stat` pattern, `apps/web/src/components/admin/overview.tsx:16, 47-55`) | Stat | 0 | Unchanged |
| `/admin/deliveries` | New | Admins | The delivery console (P9) | Tabs with counts, cards, provider tag, alert (sound), toast | Needs staff: "Nothing needs staff right now." | Pattern above, plus the warning bar |
| `/admin/orders` | New | Admins | All orders (P9) | Chips, select (event), search, table (desktop), cards (phone), badges | "No orders yet." With filters: "No orders match." with **Clear all** | Pattern above |
| `/admin/orders/[id]` | New | Admins | Order and delivery detail, staff actions, history (P9) | Copy blocks, field, `btn-primary`, `btn-danger`, dialog, key-value list, timeline | n/a | Pattern above |

### 3.2 New pages, phone first then desktop

B3c (approved by the founders on 2026-11-30) changes the market page and the booth header, and adds Shop today to `/`: see `designs/b3c-shops-first-browse.md`. Where it differs, that note wins.

**`/events/[slug]/shop`: the market's online page**
- *Phone:* a 56 px phone header with back and the event name (brief §10, `.ph-hdr`). Then the date stamp with the schedule and venue, the ordering banner, the search, and one scrolling row of category chips (brief §14). Then vendor cards in one column. Each card has the avatar, shop name, slot in mono, category tags, a sideways row of up to 6 square product tiles (name, price, badge), and **See all 14 products**.
- *Desktop:* the public header and `.wrap` width (brief §7). The title block and banner span the top, with search and chips on one line. Vendor cards sit in a grid (`auto-fit, minmax(min(360px, 100%), 1fr)`, brief §7) with the same product rows.

**`/events/[slug]/shop/[vendorSlug]`: a booth**
- *Phone:* the phone header ("Lola's Ukay"), the ordering banner, then the shop block: avatar, name, slot, categories, "See their page" (to `/vendors/[slug]`), and Copy link. Below is a two-column grid of products. Tapping a tile opens the **product sheet**: a photo carousel (swipe, with **Previous** and **Next** buttons of 44 px for anyone who can't swipe, WCAG 2.5.1, and "Photo 1 of 3"), name, price, category tag, description, a quantity stepper (44 px buttons labelled "Fewer" and "More", with the quantity announced), and **Add to basket**, or the reason it can't be added. Once something is in the basket, a sticky bar at the bottom reads "2 items · ₱1,250 + ₱80 delivery · 6.2 km" (or "+ delivery from ₱[base fee]" before there is an address, P5) with **Review order** (the same element on every width, `max-md:` classes, as the event page does, `public-event.tsx:228-237`).
- *Desktop:* the products grid on the left, with 3 to 4 columns. On the right is a sticky basket card (brief §8, `shadow-md` for the sticky summary card) with the items, quantities, subtotal and **Review order**. The product sheet becomes a centered dialog.

**`/events/[slug]/shop/[vendorSlug]/checkout`**
- *Phone:* one column in this order: From (booth), Items, Deliver to, Mobile number (only when missing), Delivery fee, Totals, How it works, Test mode. The privacy notice and the vendor line (P5) sit in the sticky action bar, directly above **Place order** with the total: "Place order · ₱1,330". The page's scroll padding at the bottom equals the bar's height, so a focused field is never hidden under the bar.
- *Desktop:* the details on the left. On the right is a sticky summary card with the totals, the test mode note, the privacy notice and the vendor line, and **Place order**.

**`/orders`**
- *Phone:* "Your orders", then cards. Each card has the shop avatar, shop name, market, `ORD-0042` in mono, the time placed, the total, the combined status badge (§4.1), and a one-line next step ("Pay by 7:15 PM", "Rider on the way").
- *Desktop:* the same cards in one column up to 720 px wide (proposed), or a table with the same columns.

**`/orders/[id]`**
- *Phone:* the phone header with `ORD-0042`. A status panel follows, changing with the state, as in the state table (§3.5): the countdown while waiting, the pay box, "Checking your payment…", the rider card, delivered, or the reason it ended. Then the progress steps (vertical, hidden once the order ended without delivery), the items and totals, the receipt (once paid), "Deliver to" (the address copy), "From" (shop, slot, market) with the line "Lola's Ukay sees your first name, barangay, city and mobile number so they can prepare your order and contact you about it." (00 §4), and help: "Something wrong? Email us at [support email] with ORD-0042." **Cancel order** shows while the order is placed or accepted.
- *Desktop:* the status panel and steps on the left. On the right is a card with the items, totals, receipt, address and shop.

**`/account/addresses/new` and `/account/addresses/[id]`**
- *Phone:* a breadcrumb back to Account and the title "Add an address" (the page sits in the signed-in shell under the site header, so no second phone header, B3a). The map takes the top 45% of the screen, with the fixed center pin, **Use my location**, and the search box on top. Under it: the barangay and city from the pin ("Barangay Buhangin, Davao City", with "Wrong barangay? Move the pin.") and **This is my door** (P4). The fields follow, with the landmark right after the house and street line. **Save address** sits in the sticky action bar.
- *Desktop:* the map on the left (about 60%) and the fields on the right, with **Save address** under them.

**`/vendor/products`**
- *Phone:* "Products" with **Add a product** (`btn-primary`). The search (`.search`), full width. Chips: All, Listed, Sold out today, Not listed. One card per product: cover (56 px square), name, price, category, badges, the **Sold out today** switch, Move up, Move down, and the actions menu in the card's top right corner. The vendor tab bar sits at the bottom.
- *Desktop:* the same in a table (brief §10, `.tbl`). Columns: Order (with up and down), Photo, Name, Category, Price (right-aligned), Status, Sold out today, and the actions menu.

**`/vendor/products/new` and `/vendor/products/[id]`**
- *Phone:* one column, no cards: the photos as one large square (the cover) and three small ones beside it, with a line under them that holds the hint or the picked photo's **Make cover** and **Remove photo**; then name, price, category (only when there is more than one to choose from), and **Add a description**. The sticky action bar holds **Save product** above **Save and add another**; the way back is the "Products" breadcrumb. On edit the bar holds **Save product** and **Cancel**, and **Stop listing** (`btn-secondary`) and **Delete product** (`btn-danger-ghost`) come at the end. Changed 2026-12-03.
- *Desktop:* the same form in one card, up to 896 px wide, with the photos beside the fields once both have 304 px, and the two buttons in a row.

**`/vendor/orders`: the inbox**
- *Phone:* the title "Orders" with "Updated 7:02 PM", the readiness strip (sound, screen, connection, P6), **Sold out today**, then the list: New (2) and In progress (3) as headed sections of one list, and a **Done** chip. A new order opens the full-screen alert over the list (P6), so nothing in the list moves for it. Cards fill the width. A new order card has a warning-colored left border while it waits, the countdown at the top right in tabular numerals, the items, and at the bottom **Accept** (`btn-primary`, two thirds of the width) and **Decline** (`btn-secondary`, one third), both 48 px tall and 12 px apart. After Accept, the full-screen "Order accepted" confirmation shows (P6). In-progress cards show their stage, the next step ("Set the items aside until 7:15 PM") and the rider.

**The full-screen new-order alert and "Order accepted" confirmation** (P6, 03 §8.1), phone first:
- *Alert:* covers the whole viewport over any `/vendor` page, with a solid background (no see-through, so the page below can't be mistaken for it). Top: **Not now** (44 px) and "1 of 2" when several wait. Middle: "New order", `ORD-0042` in mono, the countdown in tabular numerals, the items with photos and quantities (scrolling inside when long), goods ₱1,250, "For Ana · Buhangin, Davao City". Bottom, in the thumb zone: **Accept** (`btn-primary`, full width, 56 px) and **Decline** (`btn-secondary`, 48 px) under it, 12 px apart. Decline opens the decline sheet over the alert.
- *Confirmation:* the same frame: "Order accepted", `ORD-0042`, the item list, "Set the items aside until 7:15 PM", and **Undo** (`btn-secondary`, full width, 56 px) showing the count ("Undo · 8").
- *Desktop:* both are a centered dialog, 480 px wide (proposed), over a dimmed page. Tapping a card outside its buttons opens `/vendor/orders/[id]`.
- *Desktop:* the list on the left (380 px) and the selected order's detail on the right (proposed), so the vendor can answer without leaving the list.

**`/vendor/orders/[id]`**
- *Phone:* the phone header with `ORD-0042`, then the state panel with its actions (answer with the countdown, waiting for payment, get it ready, rider coming with **Call rider**, delivered, or ended with the reason). While the order is placed or accepted, **Cancel order** (`btn-danger-ghost`) opens a sheet that asks for a reason (00 §4), with the quick picks "Accepted by mistake", "It sold at the booth" and "Other" (P6). Then:
  - the items with photos, quantities and prices
  - the money, as a key-value list: "Goods ₱1,250", "Creavent fee (10%) ₱125", "You'd receive ₱1,125", with the note "Test mode. Nothing is paid out." (00 §4, money in an order)
  - "For Ana, Buhangin, Davao City" with the mobile number ("0900 000 0002") and **Call Ana** (a `tel:` link), for a problem with the order (00 §2)
  - the history with times.
- *Desktop:* two columns. The state panel and items on the left, the money and history on the right.

**`/admin/deliveries`**
- *Phone:* the sidebar collapses into the scrolling menu row (brief §7). Tabs: Needs staff (count), In progress, Done today. Full-width cards as described in P9, each with **Take this delivery**.
- *Desktop:* the same tabs, with a table: Paid (time ago), Order, Market, Booth, To (barangay), Provider, Status, Taken by, and the action.

**`/admin/orders` and `/admin/orders/[id]`**
- *Phone:* the list as cards (brief §14). The detail page puts the delivery panel first and is drawn for the Maxim account holder's phone (P9): the numbered copy blocks (1 Pickup, 2 Drop-off, 3 Recipient phone, 4 Driver note) with their Copied checks, and **Copy coordinates** and **Open map** on the pickup and drop-off blocks, then the booking form (booking reference, fare with a "₱" box and a decimal keypad, screenshot), then the rider form (name, mobile number with a phone keypad, plate in capitals), then only the next status action as the primary button. **Close as failed** and **Cancel delivery** come last, apart from it. The order, payment, people and history follow.
- *Desktop:* the detail is two columns: the delivery panel on the left, and the order, payment, people and history on the right.

### 3.3 Changed pages

- **`/events/[slug]`, public view:** the **Shop online** card goes after the "When and where" card in the summary column (`public-event.tsx:199-249`). It isn't added to the phone's sticky bar, which keeps Get directions and Copy link (brief §13). **Shop online** is the page's one brand button (brief §3). The card's text doesn't depend on the time, because the page is cached (`public-event.tsx:138-139`). The live status is on the online page.
- **`/events/[slug]`, vendor view:** the same card under the summary (`event-page.tsx:140-185`), and the price privacy of P1.
- **`/vendor`:** Needs your action (`vendor-dashboard.tsx:38-55`) gets one row per new order: "New order ORD-0042 · answer in 3:12" with **Open orders**. When the vendor has a confirmed slot at an upcoming announced market and no listed products, it shows: "Add products so customers can order from your booth at Lanang Holiday Flea." with **Add a product**.
- **`/signup`, `/verify-email`, `/login`:** see §1.1.
- **`/account`:** the Delivery addresses section goes after Personal details (`account-page.tsx:98`).
- **`/vendor/profile`:** two link rows at the top, **Products** and **Pop-ups**, shown on phones only (`max-md:` classes on the same elements), because they leave the phone tab bar (§3.4).
- **Slots tab:** the P1 panel.
- **`/admin`:** the new stat, linking to `/admin/deliveries`.

### 3.4 Navigation

**Page map additions** (sitemap §2 style):

```
Public
├── /events/[slug]/shop                          The market's online page (announced flea markets and bazaars)
└── /events/[slug]/shop/[vendorSlug]             A booth: products and basket

Consumer (any signed-in user)
├── /events/[slug]/shop/[vendorSlug]/checkout    Review and place an order
├── /orders                                      Your orders
├── /orders/[id]                                 One order: wait, pay, track
├── /account                                     + Delivery addresses section
├── /account/addresses/new                       Add an address with a map pin
└── /account/addresses/[id]                      Edit or delete an address

Vendor (vendor role)
├── /vendor/products                             Products: list, sold out today, order
├── /vendor/products/new                         Add a product
├── /vendor/products/[id]                        Edit, stop listing, delete
├── /vendor/orders                               Order inbox (live)
└── /vendor/orders/[id]                          One order

Admin
├── /admin/deliveries                            Delivery console: needs staff, in progress, done today
├── /admin/orders                                All orders
└── /admin/orders/[id]                           Order and delivery detail, staff actions
```

**Menus** (sitemap §5, `apps/web/src/components/layout/app-nav.tsx:34-56`):

| Area | Change |
|---|---|
| Account menu, any signed-in user | Adds **Your orders** (to `/orders`) above Account (`account-menu.tsx:63`) |
| Signed in, no role | The header stays: logo, Events, account menu. The landing page is `/` (§1.1) |
| Vendor side menu (desktop) | Dashboard, **Orders** (count of new orders), **Products**, Browse events, Applications, Pop-ups, Profile |
| Vendor tab bar (phone) | Dashboard, **Orders** (count dot), Browse, Applications, Profile. The bar has 5 columns (`apps/web/src/components/layout/tab-bar.tsx:11`), so **Pop-ups** leaves it and **Products** isn't added. Both are reached from the dashboard (the pop-ups block, `vendor-dashboard.tsx:119`, and the products nudge) and from the rows at the top of Profile. This changes flows §12, acceptance criteria ("The vendor menu and the phone tab bar have Pop-ups", `docs/user-flows.md:491`). See 04 §5 Q7 |
| Organizer | No change |
| Admin side menu | Overview, **Deliveries** (count needing staff), **Orders**, Approvals, Reports, Users, Events |
| Footer | No change |

### 3.5 Consumer order page states

One status panel component with four slots (headline, detail, timer, actions), filled from this table. It is the single source for the order page's copy: P5 to P10 and §4 point here, so the designs and the build don't drift. Badges are §4.1. "Steps" says whether the progress steps (P8) show.

| State (order, delivery or payment) | Headline | Detail | Timer | Actions | Badge | Steps |
|---|---|---|---|---|---|---|
| `placed` | "Waiting for Lola's Ukay" | "Keep this page open. When Lola's Ukay accepts, we play a sound and you have 10 minutes to pay." | "Answer by 7:07 PM", with minutes and seconds | **Cancel order**. **Turn on sound** only when sound isn't unlocked (after a reload) | Waiting for the vendor | Yes |
| `accepted` | Same | Same | Same | **Pay ₱1,330**, **Cancel order** | Accepted | Yes |
| `accepted`, the final minute, not extended | Same | Same, plus "Need 5 more minutes?" | "0:48 left", and the clock time | **Add 5 minutes**, **Pay ₱1,330**, **Cancel order** | Accepted | Yes |
| `accepted`, extended | Same | "Pay ₱1,330 by 7:20 PM to confirm it." and "You added 5 minutes. You can't add more." | "4:48 left", and "Items go back to the booth at 7:20 PM." | **Pay ₱1,330**, **Cancel order** | Accepted | Yes |
| `accepted`, back from the checkout | "Checking your payment…" | After one minute: "This is taking longer than usual. We'll email you when it's confirmed." | None | None | Accepted | Yes |
| `accepted`, after `pay_by` (the 2-minute grace), or Maya authenticating a payment | "Confirming payment…" | "Your items are still held. We'll update this page when Maya confirms." (P7) | None | None | Accepted | Yes |
| `accepted`, payment `failed` (Maya ended the checkout: declined, or Back to Merchant) | "Your payment didn't go through" | "Nothing was charged. You can try again until 7:15 PM." | "4:30 left", and the clock time | **Try again**, **Cancel order** | Accepted | Yes |
| `paid`, delivery not yet with a rider | "Paid. We're booking a rider." | The receipt row (P7) | None | None | Paid, booking a rider | Yes |
| `paid`, `rider_assigned` | "Your rider: Juan D. · ABC 1234" | "Going to Lola's Ukay to pick up your order." | None | **Call rider**, **Track on map** when there is a link | Rider assigned | Yes |
| `paid`, `picked_up` | "On the way to you" | The rider card | None | **Call rider**, **Track on map** | On the way to you | Yes |
| `paid`, delivery `failed` or `canceled` (not closed yet) | "Delivery problem. We're on it." | "We'll update this page and email you." | None | None | Delivery problem | Yes |
| `completed` | "Delivered at 7:48 PM" | None | None | None | Delivered | Yes, all done |
| `failed` | "We couldn't deliver this order" | The reason staff chose, and "This was a test payment, so no money moved." | None | None | Not delivered | No |
| `declined` | "Lola's Ukay can't take this order" | The reason (§4.3), any note, and "Nothing was charged." | None | **Back to Lola's Ukay** while ordering is open | Declined | No |
| `expired` | "Lola's Ukay didn't answer in time" | "Nothing was charged." | None | **Back to Lola's Ukay** while ordering is open | No answer from the vendor | No |
| `payment_expired` | "Time to pay ran out" | "Nothing was charged. Lola's Ukay has been told." | None | **Back to Lola's Ukay** while ordering is open | Not paid in time | No |
| `canceled` by the consumer | "You canceled this order" | "Nothing was charged." | None | None | Canceled by you | No |
| `canceled` by the vendor | "Lola's Ukay canceled this order" | The vendor's reason, and "Nothing was charged." | None | **Back to Lola's Ukay** while ordering is open | Canceled by the vendor | No |
| `canceled` by staff or the system | "This order was canceled" | The reason (for example "Lola's Ukay can't take this order anymore."), and "Nothing was charged." | None | None | Canceled by Creavent | No |

### 3.6 Timers, announcements and live updates

These rules hold on every page that refreshes on its own or shows a countdown: the consumer's order page, the vendor's Orders page and order page, the vendor dashboard row, and the staff console.

- **Server time.** Countdowns never trust the phone's clock, which can be minutes off. Each poll response carries `serverTime` (01 §5.4, §5.5, §5.7). Time left = the deadline minus (`serverTime` plus the time this phone has counted since that response arrived). This covers "Answer in 4:48", "9:48 left", "answer in 3:12" on the dashboard and "Paid 2 min ago" on the console.
- **Time limits (WCAG 2.2.1).** The vendor's timer relies on the real-time exception: a vendor holds goods at a live market. The consumer's pay timer can be extended once, by 5 minutes, from its final minute, which gives well over the 20 seconds WCAG 2.2.1 asks for (00 §4, P7); the cutoff math leaves room for exactly that one. In return, each page warns before the time runs out (below), and every deadline is also written as a clock time ("by 7:15 PM", "Items go back to the booth at 7:15 PM").
- **Countdowns** use `role="timer"`, which screen readers don't read out on every tick. They are never a live region.
- **One status region per page** (`role="status"`, polite, atomic) announces whole sentences, once each:
  - at 3 minutes left, at 1 minute left, and when the time runs out ("1 minute left to pay for ORD-0042. You can add 5 minutes once.");
  - every status change a refresh brings ("Lola's Ukay accepted your order. Pay by 7:15 PM.");
  - a copy on the staff console ("Copied the recipient phone").
  A refresh that changes nothing announces nothing.
- **The vendor's full-screen new-order alert and "Order accepted" confirmation** are modal dialogs (`role="alertdialog"`, `aria-modal="true"`), each announced once per order (03 §8.1). They keep focus inside while open, and the Undo count is a `role="timer"`, not announced each second.
- **Focus never moves on its own,** except for those two dialogs: they take focus on their heading when they open, because they cover the page, and give it back to where it was when they close. Otherwise a refresh can change what is on screen, but focus stays where the person left it. If the focused button disappears (for example Accept on a canceled order), focus moves to the card's status line.
- **Failed refreshes.** One failure shows nothing. Two in a row show the "Can't reach Creavent" warning bar (and "Offline" in the vendor's readiness strip). "Updated 7:02 PM" turns to the warning color, as "Last updated 7:02 PM", after 30 seconds without a successful refresh.
- **Sticky bars** (basket bar, Place order, Save address, Save product) set the page's bottom scroll padding to their height, so a focused control is never hidden under them.
- **Touch:** every control is at least 44 x 44 px (brief §13), with at least 8 px between neighbours. Accept and Decline are 48 px tall and 12 px apart.

### 3.7 Motion

Following brief §13 (curves, durations, press scale, `prefers-reduced-motion`). Motion is used only where it explains a change. The order pages change while people are rushed, so motion must never move a button someone is about to tap.

| Moment | Motion | Why |
|---|---|---|
| A card leaves New for In progress (or Done) | A 180 ms fade with an 8 px shift out, `ease-out`; the section count updates as it lands | Shows where the order went, so it doesn't seem to vanish |
| A new order card appears in the list | A 200 ms fade with an 8 px drop, `ease-out`, once | Noticed at a glance without moving tap targets |
| The full-screen new-order alert opens | Slides up with `--ease-drawer`, 200 ms, once; closes faster than it opens. Nothing behind it moves | Reads as something arriving for the vendor, like a sheet |
| Accept turns the alert into the "Order accepted" confirmation | A 200 ms crossfade in place, no slide | Same frame, new state: the vendor sees the tap landed |
| The consumer's status panel changes (accepted, paid, rider assigned) | A 200 ms crossfade of the panel. The step that is done gets its check from `scale(0.9)` with opacity | Makes the state change readable when it arrives by refresh |
| The Undo count on the confirmation | The count's text changes each second, with no motion | A plain number is enough |
| Countdowns | No motion: no rolling digits, no pulse, no blinking. The color changes to warning at 3 minutes with no transition | It changes every second, and pulsing adds stress at a busy booth |
| Each 5 or 10 second refresh | Nothing moves or flashes unless the data changed | Constant flicker hides the changes that matter |
| Copy, Accept, Decline, chips, stepper | Press feedback only: `scale(0.97)`, 120 ms (brief §13) | Tapped dozens of times a day, so it must feel instant |
| Bottom sheets (decline, sold out today, cancel, address picker) | Slide up with `--ease-drawer`, 200 ms; close faster than they open | Shows where the sheet came from and goes back to |
| Signalling a new order with a flash | Never. The alert is steady | WCAG 2.3.1 (no flashing), and flashing reads as an error |

**Reduced motion** (`prefers-reduced-motion: reduce`): only opacity changes stay, at 200 ms or less (brief §13). No shift, drop, scale or slide: cards, sheets, the full-screen alert and the confirmation appear and leave with a fade only, and checks appear without scaling. Sounds and vibration are not motion. They follow the sound switch, not this setting.

---

## 4. Status labels and badge tones

Tones are the badge classes in brief §5.1, built as `Badge` tones in `apps/web/src/components/ui/badge.tsx:12-20`: neutral `b-neutral`, info `b-info`, success `b-ok`, warning `b-warn`, danger `b-bad`. Brief §5.1 says the same status always uses the same tone. The tones here follow its examples: waiting on someone with a clock is warning, like "Payment due" and "Pending review". In the combined badge (4.1), every state in progress after payment is info, like "Slot assigned", and success is kept for Delivered, so the tones never go from green back to blue as an order moves forward. The payment row keeps Paid as success (brief §5, color table). Declined is danger. A canceled order is neutral, and its label says who canceled: cancelling is a choice, not a fault, and four different people can do it (00 §4). The event page's "Canceled" (danger, `public-event.tsx:187`) is a different thing, an event. Ended with no one at fault is neutral, like "Completed" and "Past".

Badge labels stay short enough not to wrap at 390 px (about 24 characters). Longer sentences go in the status panel (§3.5).

### 4.1 Consumers and vendors: one combined status

Consumers and vendors see one badge that combines the order and its delivery, as the vendor's applications combine the application, slot and payment (spec §4.6).

| `order_status` | `delivery_status` | Consumer label | Vendor label | Tone |
|---|---|---|---|---|
| `placed` | none | Waiting for the vendor | New order | Warning |
| `accepted` | none | Accepted (the card's next-step line says "Pay by 7:15 PM") | Waiting for payment | Warning |
| `paid` | `pending`, `booking`, `needs_staff`, `booked` | Paid, booking a rider | Paid, get it ready | Info |
| `paid` | `rider_assigned` | Rider assigned | Rider coming | Info |
| `paid` | `picked_up` | On the way to you | Picked up | Info |
| `paid` | `failed` or `canceled` (not yet closed by staff) | Delivery problem | Delivery problem | Warning |
| `completed` | `delivered` | Delivered | Delivered | Success |
| `failed` | `failed` | Not delivered | Not delivered | Danger |
| `declined` | none | Declined | Declined | Danger |
| `expired` | none | No answer from the vendor | Missed | Neutral |
| `payment_expired` | none | Not paid in time | Not paid in time | Neutral |
| `canceled` (`canceled_by` consumer, 01 §2.7) | none | Canceled by you | Canceled by the customer | Neutral |
| `canceled` (`canceled_by` vendor) | none | Canceled by the vendor | Canceled by you | Neutral |
| `canceled` (`canceled_by` staff or system) | none | Canceled by Creavent | Canceled by Creavent | Neutral |

"Pay now" isn't used as a badge: a badge is a status, and "Pay now" reads as a button.

The consumer's payment row (on `/orders/[id]`):

| `order_payment_status` | Consumer label | Tone |
|---|---|---|
| `pending` | Not paid yet | Warning |
| `paid` | Paid | Success |
| `failed` | Didn't go through (the current Maya checkout ended; Try again until `pay_by`) | Danger |
| `expired` | Time to pay ran out | Neutral |
| `refunded` | Refunded (test) | Neutral |

### 4.2 Staff: three badges

| `order_status` | Label | Tone |
|---|---|---|
| `placed` | Placed | Warning |
| `accepted` | Accepted | Warning |
| `paid` | Paid | Success |
| `completed` | Completed | Neutral |
| `declined` | Declined | Danger |
| `expired` | Expired | Neutral |
| `payment_expired` | Payment expired | Neutral |
| `canceled` | Canceled (the row also shows who: consumer, vendor, staff or system) | Neutral |
| `failed` | Failed | Danger |

| `order_payment_status` | Label | Tone |
|---|---|---|
| `pending` | Pending | Warning |
| `paid` | Paid | Success |
| `expired` | Expired | Neutral |
| `failed` | Failed | Danger |
| `refunded` | Refunded (test) | Neutral |

| `delivery_status` | Label | Tone |
|---|---|---|
| `pending` | Waiting | Neutral |
| `booking` | Booking | Info |
| `needs_staff` | Needs staff | Warning |
| `booked` | Booked | Info |
| `rider_assigned` | Rider assigned | Info |
| `picked_up` | Picked up | Info |
| `delivered` | Delivered | Success |
| `canceled` | Canceled | Danger |
| `failed` | Failed | Danger |

Provider tags (nodot, neutral): `staff_maxim` "Maxim, by staff", `grabexpress` "GrabExpress (sandbox)", `test_courier` "Test courier" (B8). `maxim_business` has no tag because it is reserved (00 §4).

### 4.3 Decline reasons

| `order_decline_reason` | The vendor picks | The consumer sees |
|---|---|---|
| `out_of_stock` | Out of stock | An item in your order is out of stock. |
| `sold_at_booth` | Just sold at the booth | An item in your order just sold at the booth. |
| `closing_soon` | Closing soon | The booth is closing soon. |
| `cannot_hand_over` | Can't hand it over now | The vendor can't hand it over right now. |
| `other` | Other (write a note) | The vendor's note only |

When there is a note, the consumer also sees "Note from Lola's Ukay: …".

"Out of stock" and "Just sold at the booth" mean nearly the same to a vendor in a hurry, and five choices are slower to scan than four. Merging them would change 00 §4's `order_decline_reason`, so this file keeps both. 04 §5 asks the founders.

### 4.4 Product badges (vendor list and booth)

| State | Label | Tone |
|---|---|---|
| Listed (`is_active`) | Listed | Success |
| Not listed | Not listed | Neutral |
| Sold out today | Sold out today | Neutral (like "Full", brief §5.1) |
| Category in `ORDER_EXCLUDED_CATEGORY_SLUGS` | Buy at the booth | Neutral, nodot tag |

"Not listed" is used instead of "Hidden", because brief §5.1 keeps "Hidden" (danger) for events an admin hid.

---

## 5. Emails

All are sent through the existing outbox and pg-boss pattern (research §1.4, `apps/api/src/notifications/outbox.service.ts:23-32`). As in spec §8.1, each one is required and always sends, so there's no unsubscribe link. Subjects follow the existing style, naming the shop, event or code (`apps/api/src/notifications/templates/render-email.tsx:173, 240`). Every email with an amount ends with "Test mode. No real money moves." Each email links to the order page (consumer `/orders/[id]`, vendor `/vendor/orders/[id]`, staff `/admin/orders/[id]`). The new `NotificationType` values (`apps/api/prisma/schema.prisma:865-886`) are named in 01.

| Trigger | Recipient | Subject | What it says |
|---|---|---|---|
| Order placed | Vendor | New order ORD-0042: answer by 7:07 PM | The items and quantities, goods ₱1,250, the drop-off barangay, "Accept or decline it in Orders. Answer by 7:07 PM. After that the order is missed and can't be accepted." |
| Order placed | Consumer | Order ORD-0042 sent to Lola's Ukay | The items, total ₱1,330, "Lola's Ukay has until 7:07 PM to accept. You pay only after they accept. Keep the order page open: when they accept, it plays a sound and you have 10 minutes to pay." |
| Accepted | Consumer | Lola's Ukay accepted ORD-0042: pay by 7:15 PM | The total, "Pay by 7:15 PM to confirm your order. If you don't, it ends and nothing is charged.", **Pay ₱1,330** |
| Declined | Consumer | Lola's Ukay can't take ORD-0042 | The reason as the consumer sees it (§4.3, for example "An item in your order is out of stock.") and any note, "Nothing was charged.", a link to the booth while ordering is open |
| Expired (no answer) | Consumer | ORD-0042 wasn't answered in time | "Lola's Ukay didn't answer by 7:07 PM, so the order ended. Nothing was charged." |
| Expired (no answer) | Vendor | You missed order ORD-0042 | "No one answered it by 7:07 PM, so it was missed. Keep Orders open with the sound on during the market." |
| Canceled by the consumer | Vendor | ORD-0042 was canceled by the customer | The items. When it was accepted: "Put the items back." |
| Canceled by the vendor | Consumer | Lola's Ukay canceled ORD-0042 | The vendor's reason, "Nothing was charged.", a link to the booth while ordering is open |
| Canceled by staff, or by the system (event hidden or canceled, vendor unavailable) | Consumer and vendor | ORD-0042 was canceled | The reason, "Nothing was charged." The vendor's copy adds "Put the items back." when it was accepted |
| Paid | Consumer | Payment received for ORD-0042 | The receipt (amount, method, time), "We're booking a rider. We'll email you their details." |
| Paid | Vendor | ORD-0042 is paid: get it ready | The items, "A rider will pick it up at B-04. We'll email you their name and plate." |
| Payment expired | Consumer | Time to pay for ORD-0042 ran out | "The order ended at 7:15 PM. Nothing was charged." |
| Payment expired | Vendor | ORD-0042 wasn't paid | "The customer didn't pay by 7:15 PM. Put the items back." |
| Rider assigned | Consumer | Your rider for ORD-0042 | The rider's name, plate and mobile number, and the tracking link when there is one |
| Rider assigned | Vendor | Rider for ORD-0042: Juan D. | The rider's name, plate and mobile number, "Hand the order to this rider at B-04." |
| Picked up | Consumer | ORD-0042 is on the way | "Juan D. picked up your order from Lola's Ukay." |
| Delivered | Consumer and vendor | ORD-0042 was delivered | The time. The vendor's copy adds the money breakdown (goods, Creavent fee, "You'd receive"), marked test mode |
| Closed as failed | Consumer and vendor | We couldn't deliver ORD-0042 | The reason. The consumer's copy says "This was a test payment, so no money moved." |
| Delivery needs staff (`staff_alert`, reasons `to_book` and `needs_staff`, 01 §7) | Staff: `STAFF_ALERT_EMAILS`, or every admin (`users.is_admin`) when it is empty (00 §4) | Book a delivery: ORD-0042 from Lola's Ukay | The market, the booth, "Paid 7:09 PM", the provider and its error for a GrabExpress handoff, and a link to the order |
| Late payment, or a payment problem (`staff_alert`, reasons `late_payment` and `payment_problem`, 01 §7) | Staff, as above | Payment problem: ORD-0042 | What happened ("Paid after time ran out", "The checkout couldn't be created", "The paid amount doesn't match") and a link to the order |

---

## 6. Screens to design

There is no mockup step (00 §2): each screen is designed in code in its build phase, phone (390 px) first, then tablet and desktop (1440 px), unless it says phone only, with `break-ui` run on it and phone screenshots of its states in the PR (04 §3). States are listed after each screen. This list feeds `04-build-plan-and-designs.md`.

### 6.1 Visitor and consumer
1. **Signup** with three choices (Shop, Sell, Run events). States: Shop selected from a basket (`for=shop`), and the "Check your inbox" screen after it.
2. **Event page, public view**, with the Shop online card. States: market with products, and no card (pop-up, or no products).
3. **Event listing card** with the "Shop online" tag (both widths).
4. **Market online page.** States: before the market, open, closed for today, ended, a category chip picked, search with no results, no products listed, online ordering off, not public yet, canceled, loading, error.
5. **Booth page.** States: open with products and the banner naming the starting delivery fee and area, before opening (Add disabled with the reason), a sold-out product (photo dimmed, text at full contrast), a food product ("Buy at the booth"), no products listed, "This booth isn't at this market", the basket bar with the starting fee (no address yet), with the exact fee and distance, and too far for delivery (phone), the basket card (desktop), photos still loading (square space reserved).
6. **Product sheet** (phone bottom sheet, desktop dialog). States: can be added (with the stepper), several photos (carousel with Previous and Next), sold out today, food, ordering not open yet, the "Added to your basket" toast.
7. **"Start a new basket?" dialog.**
8. **Checkout.** States: signed out ("Log in or create an account to order", with **Continue with Google** first), back from signup in another browser (basket restored from the link), no mobile number (inline field), no address, default address picked, the address picker sheet, the delivery fee with its distance and help (the distance formula, and the `grabexpress` quote), the fee working out and changing after another address is picked, too far for delivery, the privacy notice and vendor line beside **Place order** (no check box), price changed, item not available anymore, ordering closed, placing, error, empty basket.
9. **Address form with the map.** States: new (empty), search with suggestions, no search results, locating, location refused, pin placed and waiting for **This is my door**, the barangay and city updating as the pin moves, a pin outside Davao City (refused, Save disabled), the landmark field with its example, filled in, saving, map failed to load, edit with **Delete address**, delete confirm.
10. **Account page, Delivery addresses section.** States: none, one, several with a default.
11. **Orders list.** States: empty, with open and finished orders.
12. **Order page.** Every row of the order page states table (§3.5), drawn from one status panel component: waiting for the vendor (countdown and "Keep this page open"), waiting after a reload (with **Turn on sound**), declined (with reason and note), no answer (expired), canceled by you, by the vendor (with the reason) and by Creavent, accepted and ready to pay (mm:ss countdown with "Items go back to the booth at 7:15 PM", test mode alert), the final minute with "Need 5 more minutes?" and **Add 5 minutes**, extended ("You added 5 minutes"), "Confirming payment…" after `pay_by`, checking payment, payment didn't go through (with Try again), taking longer than usual, not paid in time, paid and booking a rider, rider assigned (with Track on map, and without), on the way to you, delivered, delivery problem, not delivered, the cancel confirm dialog. Ended orders without the progress steps. The tab title after acceptance ("(1) Pay for ORD-0042 · Creavent").
13. **Consumer emails:** order placed, accepted, declined, no answer, canceled by the vendor or by Creavent, payment received, payment expired, your rider, on the way, delivered, not delivered (§5).

### 6.2 Vendor
14. **Products list.** States: first visit (empty, with the sharing note and **Take orders online** off, 14a), ordering on, with listed, not listed and sold-out products, a food product, the "Sold out today" toast and the open-order warning on the row ("1 new order has Denim jacket. Answer it in Orders."), the row's actions menu and its delete confirm, a search with results and with none, suspended (read-only).
14a. **Take orders online** (the vendor's switch and the Vendor Terms, `orders_enabled_at`, P2). States: off, turning on (the Vendor Terms check box with its sharing line, 01 §5.5), terms not ticked (error), on, turning off ("New orders stop. Orders already placed carry on.", 00 §4), suspended (read-only).
15. **Product form.** States: new, photo uploading, photos added, a photo picked (with "Make cover"), the description asked for, food category help, validation errors, edit with Stop listing and Delete, the delete confirm.
16. **Orders inbox.** States:
    - the readiness strip: sound off with **Turn on sound**, the test chime with "Did you hear it?", the hint after **No**, all ready (sound on, screen stays on, connected), screen may sleep (no wake lock), offline
    - no orders while ordering is open, no products yet
    - the full-screen new-order alert: one order (5-minute countdown), several ("1 of 2"), under 3 minutes (warning), a long item list, closed with **Not now** (the order waiting in New), reduced motion (fade only)
    - the full-screen "Order accepted" confirmation: the item list, "Set the items aside until 7:15 PM", **Undo** with its visible 10-second count, and the refused accept ("This order was just canceled.")
    - one new order card (countdown), several new order cards
    - in progress (waiting for payment with "Set the items aside until 7:15 PM", the customer added 5 minutes ("until 7:20 PM"), confirming payment, get it ready, rider coming)
    - a card changed in place by a refresh (canceled by the customer while on screen)
    - Done (delivered, declined, missed, canceled by the customer, by you or by Creavent, not paid in time)
    - "Last updated" in the warning color, the connection lost bar, loading, error.
    Desktop: list and detail side by side.
16a. **New-order alert on another vendor page** (for example Products, with a form half filled): the full-screen alert and the title over it, without the readiness strip, and the page as it was after **Not now**.
17. **Decline sheet** with the five reasons. States: a reason picked, Other without a note (error).
18. **Sold out today sheet** (from the inbox).
19. **Vendor order page.** States: answer (countdown), time's up, waiting for payment (with the extended time, and confirming payment), the customer's first name and number with **Call Ana**, get it ready, rider coming (Call rider), picked up, delivered (with the money breakdown), declined, missed, canceled by the customer, the Cancel order sheet with its quick picks ("Accepted by mistake", "It sold at the booth", "Other"), canceled by you or by Creavent, not paid in time, wait for the rider before you pack up (last 60 minutes).
20. **Vendor dashboard** with a new order in Needs your action, and the products nudge.
21. **Phone tab bar** with Orders (count dot), and the **Profile** page's Products and Pop-ups rows (phone only).
22. **Price privacy, vendor side:** a Browse events card, the event page vendor view (summary and Slots and prices), and the apply form, each with "Price shared after approval" (the apply form with "You see it before you pay, and you can still release the slot then.", and no slot picker). The approved vendor's view for comparison, with the application page's Slot prices card.
23. **Vendor emails:** new order, missed, canceled by the customer or by Creavent, paid, not paid, rider, delivered, not delivered (§5).

### 6.3 Organizer
24. **Slots tab: Who sees slot prices**, with each option selected (Approved vendors only with its line "Vendors apply without knowing the price, so some may ask you first.") and the saved toast.
24a. **Online ordering at this event** (`events.ordering_enabled`, 00 §4). States: on (the default), off ("New orders stop. Orders already placed carry on."), and the note when the venue has no map pin ("Ordering also needs the venue's map pin.").
25. **Preview as vendor** on an `approved_vendors` event, with its alert.

### 6.4 Staff
26. **Admin overview** with the "Deliveries need staff" stat.
27. **Delivery console.** Phone first (the Maxim account holder's phone, P9), then desktop. States: Needs staff with cards (Maxim by staff, and a GrabExpress handoff with its error), taken by another staff member ("Glenn is booking this"), the Take over confirm, empty, In progress, Done today, sound off banner, connection lost bar.
28. **Order page for staff.** Phone first. States:
    - the numbered copy blocks (1 Pickup, 2 Drop-off, 3 Recipient phone, 4 Driver note), the pickup and drop-off blocks with landmark, barangay, pin, Plus Code, Google Maps link, **Copy coordinates** and **Open map**, a venue with no landmark, none copied, some "Copied", all copied
    - claimed by you, and claimed by another staff member (Take over, with its confirm)
    - only the next status action as the primary button, with Close as failed and Cancel delivery apart at the end
    - the booking form (empty, filled), the rider form, editing them
    - each status step (booked, rider assigned, picked up, delivered)
    - "This delivery changed" refusal
    - vendor suspended or event hidden alert
    - paid after time ran out alert
    - the Close as failed dialog, the Cancel order dialog (placed or accepted)
    - the history with `delivery_events`.
29. **All orders.** States: chips with counts, an event filter and search, no orders, no matches.
30. **Staff emails:** delivery needs staff, payment problem.
31. **Counts** (B7, `/admin/counts`, in the admin menu next to Deliveries; 01 §5.10). Phone first, then desktop. H1 to H5 as 00 §1 lists them, and the delivery fee against the fare by distance band and per delivered order. States: with data, one event picked, nothing yet (each part says what isn't there, never a share of zero), loading, error, and the worst case (long and unbroken names, huge counts, 100 deliveries: wide tables scroll inside their own box).

---

## 7. Issues with 00-overview and open questions

### 7.1 Issues with 00-overview

This file uses 00's names and values as they are. These are places where 00 is incomplete or unclear.

1. **Stale `maxim_web` mention.** Settled in 00 §4 and §5.
2. **Exits from `needs_staff` aren't defined.** Settled in 00 §4.
3. **No way out of `accepted` except the consumer.** Settled in 00 §4.
4. **"A phone number" is ambiguous.** Settled in 00 §4.
5. **There is nowhere to record consent.** Settled in 00 §4 (`orders.courier_consent_at`, `vendor_profiles.orders_enabled_at`).
6. **`delivery_addresses` has no `deleted_at`.** Settled in 00 §4.
7. **No delivery fee or delivery area in the config.** Settled in 00 §4 (the distance-based fee and its `DELIVERY_*` keys, the GrabExpress quote locked at placement, `DELIVERY_AREA_CITIES`).
8. **Pop-ups can't take orders.** Settled in 00 §3.
9. **The cutoff covers the timers but not the pickup.** Settled in 00 §4 (`ORDER_CUTOFF_MINUTES` 60).
10. **The catalog isn't tied to an event.** `products` belong to the vendor (00 §4), so a vendor accepted under one category at a market can sell products from other categories there, past the organizer's category limits (spec §3.2). See 04 §5 Q13.
11. **A delivery has one provider.** Settled in 00 §4 (rebooking makes a new row).
12. **No field says who is handling a delivery.** Settled in 00 §4 (`claimed_by_user_id`).
13. **`refunded` exists while refunds are out of scope.** Settled in 00 §4.
14. **"Email at every step" names no staff recipient.** Settled in 00 §4 (`STAFF_ALERT_EMAILS`).
15. **Organizers can't opt out of ordering.** Settled in 00 §4 (`events.ordering_enabled`).
16. **The Preview as vendor view of hidden prices isn't defined.** Settled in 00 §4.

### 7.2 Open questions

Open questions from this file are in `04-build-plan-and-designs.md` §5.
