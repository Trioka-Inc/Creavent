# Event shop: multi-booth basket

**Status:** built (M1 to M5). Merged on 2026-12-03 with the pickup point still open (§9, Q1): the build has the rider collect at each booth.

Last updated: 2026-12-02

Today a shopper's basket holds one booth (02 P5), and every order books its own delivery. This file lets a shopper fill one basket from **every booth at a market**, pay once, and get **one delivery**. It changes `00-overview.md`, `01-data-and-api.md`, `02-flows-and-pages.md` and `03-payments-and-delivery.md` where it says so. Everything else in them still applies.

## Contents

1. Why
2. Decisions
3. The model in one picture
4. Data
5. Status changes
6. Endpoints
7. Pages and flows
8. Delivery, emails, jobs and metrics
9. Open questions
10. Build plan
11. Acceptance criteria
12. Tests

## 1. Why

All booths at a market are at **one venue**, and the delivery fee is the distance from the venue's pin to the drop-off pin (00 §4, Delivery fee). So a basket across booths costs the shopper one fee instead of one per booth, and needs one rider instead of several. That saving is what should make shoppers buy from more booths, which feeds H2 (orders per vendor, average order value) and adds a hypothesis of its own:

| # | Hypothesis | How we judge it |
|---|---|---|
| H6 | Shoppers buy from more than one booth when one basket covers the market | Share of market orders with 2 or more booths, and booths per market order |

## 2. Decisions

| Date | Decision | Notes |
|---|---|---|
| 2026-12-02 | **One basket per market, across every booth.** Lifts "multi-booth baskets" out of 00 §3's "Not in the prototype" | Replaces 02 P5's "Start a new basket?" dialog for a second booth |
| 2026-12-02 | **No cap on booths.** A cap limits what shoppers want to buy | The per-booth limit of 20 lines (01 §2.8) still applies to each booth's order. The hourly limit (10 placements) counts market orders |
| 2026-12-02 | **Accept first, then pay, per booth.** Each booth answers its part in `ORDER_ACCEPT_MINUTES` (5) | 00 §2 stays as decided |
| 2026-12-02 | **Payment opens when every booth has answered, or when the 5 minutes run out**, whichever comes first. A booth that didn't answer expires and drops out | The shopper never waits more than 5 minutes |
| 2026-12-02 | **The same delivery fee** as a one-booth order: the venue-to-address distance formula, charged once per market order | No per-booth extra |
| 2026-12-02 | **Refunds when something fails after payment.** A booth that can't hand over is refunded its goods; a delivery that fails is refunded in full, delivery fee included | Refunds stay a record in test mode (00 §4). No money moves |
| 2026-12-02 | **Pickup point undecided.** Build with the venue's pin as the one pickup and the booth list as the rider's stops (§8.1) | Q1 open. Until 2026-12-03 it held the merge to main |

## 3. The model in one picture

```
market_order MKT-0007  (one shopper, one market, one address, one fee, one payment, one delivery)
├── order ORD-0101  Lola's Ukay   B-04   accepted   ← the vendor's inbox works on this, as today
├── order ORD-0102  Kape't Kahoy  C-11   declined
└── order ORD-0103  Thrift Tita   A-02   accepted
order_payments: one row on MKT-0007, amount = ORD-0101 + ORD-0103 subtotals + the delivery fee
deliveries:     one row on MKT-0007, pickup stops B-04 and A-02
```

- **The booth order (`orders`) stays the vendor's unit.** Inbox, one-tap accept with Undo, decline reasons, commission and the vendor's emails don't change.
- **The market order (`market_orders`) is the shopper's unit.** It holds what is shared: the address, the delivery fee, the payment window, the payment and the delivery.
- **A one-booth basket is a market order with one booth order.** There is one code path; nothing keeps the old shape.

## 4. Data

### 4.1 New enum `market_order_status`

| Value | Meaning |
|---|---|
| `waiting` | Placed. At least one booth order is still `placed` |
| `awaiting_payment` | Every booth answered (or ran out of time), and at least one accepted. `pay_by` is set |
| `paid` | Maya confirmed the payment |
| `completed` | Delivered. Booth orders that failed before pickup stay `failed` with their refund |
| `failed` | Nothing reached the shopper: the delivery failed, or every paid booth order failed |
| `unfulfilled` | No booth accepted: all declined, expired or were canceled by their vendor or the system |
| `canceled` | The shopper, staff or the system canceled the whole market order before payment |
| `payment_expired` | Not paid by `pay_by` |

### 4.2 New table `market_orders`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| number | int (SERIAL) | not null | sequence | Unique. Shown as `MKT-0001` (`marketOrderNumber()` in `shared/orders.ts`) |
| event_id | uuid | not null | | FK `events(id)` RESTRICT |
| consumer_user_id | uuid | not null | | FK `users(id)` RESTRICT |
| status | market_order_status | not null | `'waiting'` | |
| delivery_fee | numeric(10,2) | not null | | Moved from `orders`. Locked at placement |
| delivery_distance_km | numeric(6,2) | not null | | Moved from `orders` |
| delivery_fee_basis | delivery_fee_basis | not null | | Moved from `orders` |
| dropoff_snapshot | jsonb | null | | Moved from `orders` (01 §9.2 keys). Null after retention |
| courier_consent_at | timestamptz | not null | | Moved from `orders` |
| accept_by | timestamptz | not null | | `placed_at + ORDER_ACCEPT_MINUTES`. Every booth order gets the same value |
| payment_opened_at | timestamptz | null | | When it went `awaiting_payment` |
| pay_by | timestamptz | null | | Moved from `orders`. `payment_opened_at + ORDER_PAY_MINUTES` |
| pay_extended_at | timestamptz | null | | Moved from `orders` |
| canceled_by | order_canceled_by | null | | Set exactly when `canceled` |
| cancel_reason | text | null | | Staff or system reason. Up to 300 |
| fail_reason | text | null | | Staff's reason when they close it as `failed`. Up to 500 |
| currency | char(3) | not null | `'PHP'` | |
| placed_at | timestamptz | not null | `now()` | |
| paid_at, completed_at, failed_at, unfulfilled_at, canceled_at, payment_expired_at | timestamptz | null | | One per status |
| created_at, updated_at | timestamptz | not null | | |

What the shopper pays is worked out, not stored: the subtotals of the booth orders that are `accepted` (before payment) or `paid` / `completed` / `failed` (after), plus `delivery_fee`. The payment row stores the amount that was charged (4.4).

```sql
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_money_check" CHECK ("delivery_fee" >= 0 AND "delivery_distance_km" >= 0);
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_pay_by_check" CHECK (("payment_opened_at" IS NULL) = ("pay_by" IS NULL));
ALTER TABLE "market_orders" ADD CONSTRAINT "market_orders_canceled_by_check" CHECK (("status" = 'canceled') = ("canceled_by" IS NOT NULL));
CREATE INDEX "market_orders_accept_by_idx" ON "market_orders" ("accept_by") WHERE "status" = 'waiting';
CREATE INDEX "market_orders_pay_by_idx" ON "market_orders" ("pay_by") WHERE "status" = 'awaiting_payment';
```

Prisma: `@@index([consumerUserId, placedAt])`, `@@index([eventId, status])`.

### 4.3 Changes to `orders`

- **Add** `market_order_id` uuid not null, FK `market_orders(id)` RESTRICT, indexed. One booth order per booth in a market order: `UNIQUE (market_order_id, slot_assignment_id)`.
- **Move to `market_orders`** and drop from `orders`: `delivery_fee`, `delivery_distance_km`, `delivery_fee_basis`, `dropoff_snapshot`, `courier_consent_at`, `pay_by`, `pay_extended_at`.
- **Drop** `total` (a booth order no longer has a delivery fee of its own). `orders_money_check` becomes `subtotal > 0 AND commission_rate` and `commission_amount` as before. `orders_pay_by_check` and `orders_pay_extended_check` go with their columns.
- **Keep** `subtotal`, commission, `pickup_snapshot` (each booth's own), `accept_by` (copied from the market order, so the vendor queries and the expire job don't need a join), decline, cancel and fail fields, and the per-status times.
- `orders_one_placed_per_booth_key` stays: one waiting order per shopper per booth, across market orders.

### 4.4 Changes to `order_payments`

- `order_id` becomes `market_order_id` (unique, FK `market_orders(id)`). One payment record per market order. Everything else in 01 §2.9 stays, including Try again replacing the provider fields.
- `amount` is set when payment opens, and **set again** if a booth drops out before payment (a vendor or system cancel of an accepted booth order, 5.3). It is changed only while the payment has no open checkout at Maya: the cancel ends the checkout first, as 03 §2.5 does today.

### 4.5 New table `order_refunds`

A refund owed to the shopper, and staff's record that it was handled (00 §4: test mode, no money moves). Replaces the payment-level `refunded` status as the way staff find what to refund.

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| order_payment_id | uuid | not null | | FK `order_payments(id)` RESTRICT |
| order_id | uuid | null | | FK `orders(id)` RESTRICT. The booth order refunded; null for the delivery fee or a late payment |
| kind | order_refund_kind | not null | | `booth_failed` (a booth's goods), `delivery_failed` (everything still paid, fee included), `late_payment` (the whole amount) |
| amount | numeric(10,2) | not null | | Check `> 0` |
| status | order_refund_status | not null | `'due'` | `due`, `refunded` |
| reason | text | not null | | Why, shown to staff and in the shopper's email |
| refunded_by_user_id | uuid | null | | FK `users(id)` SET NULL. The staff member who recorded it |
| refunded_at | timestamptz | null | | |
| note | text | null | | Staff's note when recording it |
| created_at, updated_at | timestamptz | not null | | |

```sql
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_amount_check" CHECK ("amount" > 0);
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_done_check" CHECK (("status" = 'refunded') = ("refunded_at" IS NOT NULL));
-- One refund per failed booth order.
CREATE UNIQUE INDEX "order_refunds_booth_key" ON "order_refunds" ("order_id") WHERE "order_id" IS NOT NULL;
CREATE INDEX "order_refunds_due_idx" ON "order_refunds" ("created_at") WHERE "status" = 'due';
```

The sum of a payment's refunds never exceeds its `amount` (app check). When refunds reach the amount, the payment goes `refunded` (01 §3.3 `refund`, now done by the system when the last refund is recorded).

### 4.6 Changes to `deliveries`

`order_id` becomes `market_order_id` (FK `market_orders(id)`). `deliveries_one_active_per_order_key` becomes one active delivery per market order. `quote_amount` is `market_orders.delivery_fee`.

### 4.7 Migration

One migration, `<timestamp>_market_orders`:
1. Create the three enums (`market_order_status`, `order_refund_kind`, `order_refund_status`), `market_orders` and `order_refunds`.
2. **Backfill one market order per existing order**, copying the moved columns and `accept_by`. Status: `placed` → `waiting`; `accepted` → `awaiting_payment` (`payment_opened_at = accepted_at`); `declined`, `expired` → `unfulfilled`; `canceled` → `canceled` (same `canceled_by` and reason); `paid`, `payment_expired`, `completed`, `failed` → the same. Per-status times copied where they exist.
3. Point `order_payments` and `deliveries` at the new rows.
4. Backfill `order_refunds`: a `refunded` payment gets one `refunded` row (kind `delivery_failed` or `late_payment`); a `paid` payment whose order is `failed`, `canceled` or `payment_expired` gets one `due` row.
5. Drop the moved columns and old indexes from `orders`.

The demo seed builds market orders, including one with three booths where one declines (01 §10).

## 5. Status changes

### 5.1 The pattern

`changeMarketOrderStatus` (`src/orders/market-order-status.ts`) copies 01 §3.1: an action table with from, to, the timestamp it sets, a guarded `updateMany`, and side effects in the caller's transaction.

**Every change to a booth order locks its market order first** (`SELECT ... FOR UPDATE` on the `market_orders` row), then changes the booth order, then calls `settleMarketOrder(tx, marketOrderId)`. Two vendors answering at the same moment are taken one after the other, so the last answer is the one that opens payment, exactly once.

### 5.2 `settleMarketOrder`

Reads the market order and its booth orders and makes at most one move:

| Market order | When | Move |
|---|---|---|
| `waiting` | No booth order is `placed`, at least one `accepted` | `open_payment` → `awaiting_payment`: `payment_opened_at = now`, `pay_by = now + ORDER_PAY_MINUTES`, insert the `order_payments` row (`pending`, amount = accepted subtotals + fee). Email `market_order_payable` to the shopper |
| `waiting` | No booth order is `placed` or `accepted` | `unfulfill` → `unfulfilled`. Email `market_order_unfulfilled` to the shopper |
| `awaiting_payment` | No booth order is `accepted` (the last one was canceled by its vendor or the system) | `unfulfill` → `unfulfilled`; the `pending` or `failed` payment goes `expire` |
| `awaiting_payment` | A booth order left `accepted`, others remain | Set the payment's `amount` again (4.4). Email `order_canceled` to the shopper names the new total |
| `paid` | No booth order is `paid` (every one `failed`) | `fail` → `failed`: cancel the active delivery (before pickup, 01 §3.4), refund the delivery fee (`delivery_failed`, the fee only, since each booth already has its own refund). Email `order_failed` to the shopper |

### 5.3 `changeOrderStatus` (01 §3.2), what changes

| Action | Change |
|---|---|
| `accept` | No longer sets `pay_by` or inserts the payment, and no longer emails the shopper. `settleMarketOrder` opens payment when this was the last answer |
| `decline` | No email to the shopper (their next email is `market_order_payable` or `market_order_unfulfilled`, which names every booth's answer). Then settle |
| `expire` | The vendor's email stays; the shopper's is folded into the settle email. Then settle |
| `cancel` | **By the shopper:** only through the market order (`cancel` on the whole market order, 5.4). A shopper can't cancel one booth. **By the vendor or the system:** one booth order, then settle. If the market order is `awaiting_payment` with a checkout, the vendor's route ends the checkout at Maya first and refuses when Maya says paid or in progress, as 03 §2.5 does today |
| `pay`, `expire_payment` | Called by the market order's `pay` and `expire_payment` for every booth order that is `accepted`. No longer run on their own |
| `complete` | Called by the market order's `complete` for every booth order that is `paid` |
| `fail` | **New callers.** (a) The vendor's **Can't hand it over** on a `paid` booth order before the delivery is `picked_up` (02 changes, 7.3), with a reason. (b) Staff, on one booth order, before pickup. (c) The market order's `fail`, for every booth order still `paid`. (a) and (b) create an `order_refunds` row (`booth_failed`, the booth's subtotal), email `order_failed` to both sides, then settle. The staff rule "only when the order has no active delivery" (01 §3.2) no longer applies to one booth: the delivery carries on for the others |

### 5.4 `changeMarketOrderStatus`

| Action | From | To | Who | Side effects |
|---|---|---|---|---|
| `open_payment` | `waiting` | `awaiting_payment` | `settleMarketOrder` | 5.2 |
| `unfulfill` | `waiting`, `awaiting_payment` | `unfulfilled` | `settleMarketOrder` | 5.2 |
| `cancel` | `waiting`, `awaiting_payment` | `canceled` | The shopper; staff with a reason; the system when the event is hidden or canceled. Refused when the payment is `paid` | Every booth order that is `placed` or `accepted` goes `cancel` with the same `canceled_by`. A `placed` booth order at or after `accept_by` goes `expire` instead (01 §3.2, for H3). The shopper's route ends the checkout at Maya first (03 §2.5). Email `order_canceled` to each affected vendor, and to the shopper unless they canceled |
| `pay` | `awaiting_payment` | `paid` | `applyMayaPayment` (01 §3.3) | Every `accepted` booth order goes `pay`. Insert one `deliveries` row as 01 §3.2 `pay` does today, on the market order. Email `order_paid`: one receipt to the shopper (every booth's lines and the fee), one to each vendor (their booth's lines) |
| `expire_payment` | `awaiting_payment` | `payment_expired` | The `expire-orders` job, with the same Maya rules as today (01 §3.2) | Every `accepted` booth order goes `expire_payment`. Emails as today, the shopper's once |
| `complete` | `paid` | `completed` | `changeDeliveryStatus` `deliver` | Every `paid` booth order goes `complete` |
| `fail` | `paid` | `failed` | Staff closing a failed delivery (01 §5.7 B6 `fail`), or `settleMarketOrder` | Every `paid` booth order goes `fail`. One `order_refunds` row (`delivery_failed`) for what is still paid and not yet refunded: the remaining subtotals plus the delivery fee |

**Late payment** (00 §4): a payment confirmed after the market order is `canceled`, `payment_expired` or `unfulfilled` creates an `order_refunds` row (`late_payment`, the whole amount) and the `staff_alert` (`late_payment`) as today.

**System cancels** (01 §3.2): hiding or canceling an event cancels whole market orders. Suspending a vendor or removing them from an event cancels only their booth orders, then settles each market order.

## 6. Endpoints

### 6.1 Shopper (01 §5.4 changes)

| Method | Path | Change |
|---|---|---|
| POST | `/api/events/:slug/orders/quote` | `vendorProfileId` is gone. Request `{ addressId?, items? }`, items from any booths at this market. Response adds `booths: { vendorProfileId, shopName, slotLabel, items, subtotal }[]`; `subtotal` and `total` cover every booth. A booth that doesn't take orders, or an item that can't be ordered, is 409 naming the booth or the item, as today. Without items, it answers the delivery fee only, so the market page's basket bar can show it |
| POST | `/api/events/:slug/orders` | `vendorProfileId` is gone. Request `{ items: { productId, quantity, unitPrice }[], addressId, deliveryFee }`. Places one market order and one booth order per booth, in one transaction, with the checks of 01 §5.4 per booth (window, orderable, price, not your own booth). Any booth failing refuses the whole placement, naming it, so the shopper can remove it and try again. 409 "You already have an order waiting at Lola's Ukay" (P2002 on `orders_one_placed_per_booth_key`). Returns `consumerMarketOrderSchema` (201) |
| GET | `/api/orders` | Lists the shopper's market orders, newest first |
| GET | `/api/orders/:id` | `:id` is a market order. A booth order's id answers with its market order (the same body, no redirect), so links in older emails still work |
| POST | `/api/orders/:id/cancel` | Cancels the whole market order (5.4) |
| POST | `/api/orders/:id/pay`, `/extend-payment`, `/payment/check` | Same rules as today, on the market order and its payment. The Maya checkout lists every accepted booth's lines and one delivery fee line (03 §2.2) |

`consumerMarketOrderSchema`: `id`, `number` (`MKT-0001`), `status`, `event`, `booths` (per booth order: `orderNumber`, `shopName`, `slug`, `slotLabel`, `status`, `items`, `subtotal`, `declineReason`, `declineNote`, `cancelReason`, `canceledBy`, `failReason`, `refund` (`amount`, `status`) or null), `deliveryFee`, `total` (what is or was charged), `currency`, `dropoff`, `placedAt`, `acceptBy`, `paymentOpenedAt`, `payBy`, `payExtendedAt`, `payExtensionMinutes`, `serverTime`, `canCancel`, `canPay`, `payment`, `refunds` (sum due and refunded), `delivery` (as today). The order page polls it every 10 seconds while it isn't ended.

### 6.2 Vendor (01 §5.5 changes)

- `vendorOrderSchema` adds `waitingForOtherBooths: boolean` and `paymentOpensBy` (the market order's `accept_by`) while the market order is `waiting`, and `boothCount` (how many booths share the delivery). `payBy` and `payExtendedAt` come from the market order. Dropoff fields come from the market order's snapshot.
- New `POST /api/vendor/orders/:id/cannot-hand-over` `{ reason }`: own, role not suspended, booth order `paid`, delivery not yet `picked_up`. 409 "The rider already has this order". Runs 5.3 `fail` (a).

### 6.3 Staff (01 §5.7 changes)

- New `POST /api/admin/orders/:id/booths/:orderId/fail` `{ reason }` (`:id` the market order, `:orderId` the booth order): 5.3 `fail` (b). Answers `{ ok: true }`.
- New `GET /api/admin/refunds?view=due|refunded`: due ones oldest first, recorded ones newest first, at most 100. Each with its kind, amount, reason, market order and booth order numbers, shop, event, shopper and payment method, and who recorded it, when, with their note.
- New `POST /api/admin/refunds/:id/record` `{ note }`: sets one refund `refunded` (a record only). Answers `{ ok: true }`.
- The delivery card (03 §4.2) shows every booth to collect from (8.1): `stops[]` with each booth order's `orderId`, number, status, shop, slot label, vendor name and phone, and items.
- Not built: a staff list of market orders. Staff reach a basket from its delivery, and refunds from the Refunds page.

## 7. Pages and flows

### 7.1 The basket (02 P5 changes)

- **One basket per market**, in this browser (`apps/web/src/lib/basket.ts`): `{ eventSlug, booths: { vendorSlug, vendorProfileId, shopName, slotLabel, items }[] }`. Adding from another booth at the same market adds to it. Adding from **another market** keeps 02 P5's dialog, worded for markets: "Start a new basket? Your basket from Lanang Holiday Flea will be cleared."
- **The basket bar** shows on the market page and every booth page: "5 items from 3 booths · ₱2,400 + ₱80 delivery · 6.2 km", or "+ delivery from ₱[base fee]" before there is an address. **Review order**. On desktop, the sticky basket card groups the items by booth.
- **Removing** a whole booth happens at the checkout (**Remove from basket** on a booth that refuses); the basket bar has no sheet. A booth with no items left leaves the basket.

### 7.2 Checkout and the order page

- **Checkout** moves to `/events/[slug]/shop/checkout?items=...` (items from any booth). The old `/events/[slug]/shop/[vendorSlug]/checkout` redirects there with its query. `checkout` is a reserved vendor slug, so no booth page can take that address. Items are grouped by booth with each booth's subtotal, then one delivery fee line and the total. Above **Place order**: "Each booth accepts its part. You pay only for what they accept, and one rider brings everything."
- **A booth refuses at Place order** (closed, an item sold out, a price changed): the error names the booth and item, and the checkout offers **Remove from basket** for it.
- **Waiting** (`/orders/[id]`, market order `waiting`): one row per booth with its state (Waiting, Accepted, Declined with the reason) and one countdown to `accept_by`: "Booths have until 2:35 PM to answer. You can pay as soon as they all have."
- **Ready to pay** (`awaiting_payment`): the booths that accepted, with their lines; the ones that declined or didn't answer, struck through with the reason ("Didn't answer in time"); the new total; **Pay ₱1,330** and **Cancel order**. The payment countdown and extension are 02 P7's.
- **No booth accepted** (`unfulfilled`): "None of the booths could take this order. Nothing was charged." with **Back to the market**.
- **After payment:** delivery tracking as today, one rider. A booth that couldn't hand over shows "Lola's Ukay couldn't hand over your items. ₱450 will be refunded." The total shows what was charged and what is being refunded.
- **Orders list** (`/orders`): one row per market order: "MKT-0007 · 3 booths · ₱1,330".

### 7.3 Vendor (02 P6 changes)

- **Accepted, waiting for other booths:** the card reads "Accepted. The buyer ordered from 3 booths. They can pay once all have answered, by 2:35 PM at the latest." Then the usual "Set the items aside until [pay_by]" once payment opens.
- **Paid:** the card says "One rider collects from 3 booths" and, while the rider hasn't picked up, a **Can't hand it over** action (reason required: Out of stock, Just sold at the booth, Other with a note). The confirmation says "The buyer gets ₱450 back. The rest of their order still goes out."

### 7.4 Staff (02 P9 changes)

- The delivery card lists every booth to collect from: shop, slot label, vendor name and phone, item count. A booth that failed is struck through.
- The delivery card has **Close as failed** on each booth still `paid`, until the rider picks up: a reason sheet ("Close ORD-0044 as failed?"), then the booth is struck through.
- **Refunds** (`/admin/refunds`, in the admin menu after Counts): tabs **Due** and **Refunded**. Each due refund has **Record refund**, which asks how it was refunded (required). The page says test mode: no money moves.

## 8. Delivery, emails, jobs and metrics

### 8.1 Delivery (03 changes)

- `DeliveryJob` (03 §3.1): `orderReference` is `MKT-0001`; `pickup` is the venue (the first booth's `pickup_snapshot` venue fields: every booth shares them) with `name` "[event name] (3 booths)" and the venue's entry notes; new `stops: { shopName, slotLabel, vendorName, vendorPhone, items }[]`, the booths still `paid`, in slot label order; `items` and `goodsValue` cover every stop.
- `test_courier` ignores `stops`. `staff_maxim`'s copy block (03 §4.2) lists the stops in the driver note. GrabExpress (sandbox) sends the stops in its notes field.
- **Pickup point (Q1).** Until it is decided, the pickup is the venue pin and the rider collects from each stop. A collection point would replace the stops with one desk and add a "handed to the desk" step per booth.
- A booth that fails before pickup is dropped from the stops the next time the delivery card or a refresh reads them. A booked API courier is not rebooked for it.

### 8.2 Emails (01 §7 changes)

| Type | Change |
|---|---|
| `order_placed` | Shopper: one email for the market order, every booth's lines. Vendor: as today, their booth only |
| `order_accepted`, `order_declined`, `order_expired` (shopper side) | No longer sent to the shopper. Vendor side of `order_expired` stays |
| `market_order_payable` (new) | Shopper, when payment opens: each booth's answer, the total, `payBy` |
| `market_order_unfulfilled` (new) | Shopper: no booth accepted, nothing charged |
| `order_canceled` | As today per booth for vendors. The shopper gets one per market order cancel, and one when a vendor or the system drops a booth, naming the new total |
| `order_paid` | Shopper: one receipt. Vendors: one each |
| `order_failed` | Shopper and that vendor when one booth fails, naming the refund. Shopper and every vendor when the whole market order fails |
| `order_completed` | Shopper once, each vendor once |

### 8.3 Jobs (01 §6 changes)

- `expire-orders`: `waiting` market orders with `accept_by <= now`: lock, expire every booth order still `placed`, then settle (which opens payment or ends it `unfulfilled`). The payment part of the job (`runPaymentJobs`) works on market orders and their payments; the Maya rules don't change.
- `book-delivery`, `refresh-deliveries`, `orders-end-of-day`: on market orders' deliveries; unchanged otherwise.

### 8.4 Metrics (01 §5.10 changes)

- H2 stays per booth order. H3 stays per booth order (the shared `accept_by` changes nothing).
- New H6 `baskets`: market orders placed, the share with 2 or more booths, and the average booths per market order (2 decimals); the same for paid ones (`paid_at` set). Narrowed by event like H1 to H4.
- H4 counts deliveries per market order.

## 9. Open questions

| # | Question | Proposed until decided |
|---|---|---|
| Q1 | **Pickup point:** the rider collects at each booth, or vendors bring items to a collection point (organizer's or Creavent's desk)? | The rider collects at each booth (8.1). Held the merge to main until 2026-12-03, when it was merged with this still open |
| Q2 | Refunds through Maya's sandbox refund or void API, or a staff record only? | A record only, as 00 §4 |
| Q3 | Does a vendor's **Can't hand it over** after payment need staff approval first? | No: the vendor's tap fails the booth order and the refund is due at once |
| Q4 | Should the shopper be able to drop one booth while waiting or before paying? | No: they pay for what was accepted or cancel the whole order |

## 10. Build plan

One branch, `feat/multi-booth-basket`, test first (CLAUDE.md), one commit per step, one PR, squash-merged on 2026-12-03 with Q1 still open:

| Step | What | Done when |
|---|---|---|
| M1 | Migration and backfill (4.7), Prisma models, `market-order-status.ts`, `settleMarketOrder`, refunds | Integration tests for every row of 5.2 to 5.4, the backfill and the two-vendors-at-once lock pass |
| M2 | Endpoints (6), Maya checkout lines, `expire-orders`, delivery job input with `stops` | API integration tests for multi-booth quote, place, pay, cancel, can't hand over, refunds |
| M3 | Web basket across booths, basket bar on the market page, the new checkout route and redirect | Component tests; checked at 375 px first |
| M4 | Shopper order page and list, vendor card and Can't hand it over, staff delivery card, order page and refunds | Component tests; phone screenshots in the PR |
| M5 | Emails, H6 metrics, seed, demo walkthrough | Templates render; seed shows a three-booth order |

## 11. Acceptance criteria

- **Given** a shopper with items from Lola's Ukay, **when** they add an item from Thrift Tita at the same market, **then** it joins the same basket, with no dialog.
- **Given** a basket from 12 booths, **then** it can be placed (no cap on booths).
- **Given** an item from another market, **then** the "Start a new basket?" dialog asks before clearing the basket.
- **Given** a basket from 3 booths and an address in range, **then** the checkout shows each booth's subtotal and **one** delivery fee, equal to a one-booth order's fee to the same address.
- **Given** one booth closed or one item sold out at Place order, **then** nothing is placed, and the error names that booth or item with **Remove from basket**.
- **Given** a placed market order, **then** each vendor sees only their own booth order in their inbox, with the 5-minute timer.
- **Given** all 3 booths answer within 2 minutes and 2 accept, **then** payment opens at once for those 2 booths' items plus the delivery fee, with 10 minutes to pay.
- **Given** 2 booths accept and 1 doesn't answer, **then** payment opens when the 5 minutes run out, and the missing booth shows "Didn't answer in time".
- **Given** no booth accepts, **then** the market order ends `unfulfilled` and nothing can be paid.
- **Given** two vendors accept at the same moment as the last answers, **then** payment opens once, with one payment row.
- **Given** an accepted booth's vendor cancels before the shopper pays, **then** the total drops by that booth's subtotal, and an open checkout is ended first.
- **Given** a paid market order, **then** one delivery is created, listing every booth as a stop.
- **Given** a vendor taps **Can't hand it over** before pickup, **then** their booth order fails, a refund of its subtotal is due, the shopper is told, and the delivery carries on for the rest.
- **Given** every paid booth fails, **then** the delivery is canceled, the market order fails, and the delivery fee is refunded too.
- **Given** the delivery fails and staff close it, **then** every paid booth order fails and one refund of what is still paid, fee included, is due.
- **Given** a refund is due, **then** staff see it under "Needs a refund" and can record it.
- **Given** a link to an old booth order (`/orders/<order id>`), **then** it opens its market order.

## 12. Tests

- **Unit:** settling (every row of 5.2) as a pure decision on statuses; the amount after a booth drops out; refund amounts never exceeding the payment; basket add, remove and parse across booths.
- **Integration** (`apps/api/test/integration`): place across booths (one booth refused refuses all); two vendors answering at once (lock); expire job opening payment; pay creating one delivery; vendor cancel after payment opened (checkout ended, amount changed); can't hand over; all booths failing; delivery failing; late payment; the migration's backfill on a database with orders in every status.
- **Web** (Vitest and Testing Library): the basket bar across booths, the checkout's booth groups and Remove from basket, the waiting and ready-to-pay states, the vendor's waiting card and Can't hand it over.
