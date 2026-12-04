# Creavent prototype: data and API

**Status:** draft spec, waiting for founder review.

Last updated: 2026-12-01 (B8: the test courier and automatic booking)

Read `00-overview.md` first. This file uses its canonical names exactly. Where it adds a name 00 doesn't have (a column, a queue, an email type), the name is marked **(new)** the first time. Anything this file proposes beyond 00 is marked **(proposed)**. Anything worked out from the code rather than read in it is marked **(inferred)**. Code is cited as `path:line`, with `apps/api/src/` shortened to `src/`, `apps/api/prisma/schema.prisma` to `schema`, and `packages/shared/src/` to `shared/`.

Where this file and a base doc in `docs/` disagree, this file wins for the prototype (00-overview.md:7). The base docs are not edited.

## Contents

1. Summary of changes
2. Schema
3. Status-change functions
4. Slot price privacy (F1)
5. Endpoints
6. Jobs and worker
7. Notifications
8. Config
9. Audit, retention and privacy
10. Seed data
11. Tests
12. Issues with 00-overview and open questions

## 1. Summary of changes

| Area | Change | Feature |
|---|---|---|
| `events` | New column `slot_price_visibility` and enum `slot_price_visibility`. Existing rows `all_vendors`, new rows `approved_vendors` | F1 |
| `events`, `vendor_profiles` | New columns `events.ordering_enabled` (the organizer's switch) and `vendor_profiles.orders_enabled_at` (the vendor's switch and acceptance of the Vendor Terms), 00 §4 | F5 |
| Vendor endpoints | Browse, the vendor view of the event page, the apply form and the change-of-plans slot list leave out price fields when the viewer may not see them, and say so with `pricesHidden` | F1 |
| `products`, `product_photos` | New tables. Vendor catalog endpoints under `/api/vendor/products` | F2 |
| `file_purpose` | New values `product_photo` (public) and `delivery_evidence` (private, staff only) | F2, F7 |
| Market page | New public endpoint `GET /api/public/events/:slug/market`, cached by tags like the event page | F3 |
| `delivery_addresses` | New table. Endpoints under `/api/me/addresses` for any signed-in user | F4 |
| `orders`, `order_items` | New tables, `order_status`, `order_decline_reason` and `delivery_fee_basis` enums, `changeOrderStatus`, the distance-based delivery fee (5.8). Consumer endpoints under `/api/events/:slug/orders` and `/api/orders`, vendor inbox under `/api/vendor/orders` | F5, F10 |
| `order_payments`, `payment_webhook_events` | New tables, `order_payment_status`, `applyMayaPayment`, the Maya webhook (B5, Maya Checkout's sandbox, 00 §2) | F6 |
| `deliveries`, `delivery_events` | New tables, `delivery_provider`, `delivery_status`, `delivery_event_kind` (new), `changeDeliveryStatus`, GrabExpress webhook, staff console endpoints | F7, F9 |
| `notification_type` | 12 new values (section 7) | F8 |
| Jobs | New queues `expire-orders` (also the payment checks and `pay_by`), `book-delivery`, `refresh-deliveries`, `cancel-stray-delivery`, `orders-end-of-day`. The `retention` job also purges order records | F5 to F7 |
| Config | The 17 keys of 00 plus provider secrets (section 8). The API and worker refuse to start on bad values or live keys. Bad delivery fee keys never stop them: ordering answers 503 instead | all |
| Seed | A live market running today, consumers with addresses, products, and orders, payments and deliveries in every status | all |
| `market_view_counts` | New table (B7): daily counts of market page visits and product sheets opened, for H1. `POST /api/public/events/:slug/market/views` adds to them, and `GET /api/admin/counts` reads H1 to H5 and the fee against the fare (5.10) | Metrics |

## 2. Schema

### 2.1 Conventions this file copies

From `docs/data-model.md` §1 (data-model.md:19-28):
- `id uuid` primary key with `@default(uuid()) @db.Uuid` (schema:49).
- `created_at` and, where rows change, `updated_at`, both `@db.Timestamptz` (schema:62-63).
- Money is `@db.Decimal(10, 2)` plus `currency String @default("PHP") @db.Char(3)` (schema:780-782).
- Enums are Prisma enums mapped to snake_case Postgres types with `@@map` (schema:15-20).
- Columns are camelCase in code and `@map`ped to snake_case (schema:1-2).
- Partial unique indexes and check constraints are raw SQL appended to the generated migration, because Prisma can't express them (docs/architecture.md:150-152; the comment at schema:476-477; examples in `migrations/20261115042950_slot_assignments/migration.sql:109-115` and `migrations/20261117090000_reports/migration.sql:71-82`).
- A unique violation on a partial index still reaches the code as Prisma error `P2002`, which the service maps to a 409, as `src/applications/vendor-applications.service.ts:152-156` does.
- No hard deletes for rows people need as records (data-model.md:27). The exception here is delivery events, deleted at retention (section 9). A deleted delivery address keeps its row with every personal field cleared (2.6, 00 §4).

### 2.2 New enums

```prisma
// Who sees an event's slot prices (docs/event-shop/00-overview.md §4).
enum SlotPriceVisibility {
  all_vendors
  approved_vendors

  @@map("slot_price_visibility")
}

enum OrderStatus {
  placed
  accepted
  declined
  expired
  canceled
  paid
  payment_expired
  completed
  failed

  @@map("order_status")
}

// Modelled on ReportReason (schema:927-935). `other` needs a note.
enum OrderDeclineReason {
  out_of_stock
  sold_at_booth
  closing_soon
  cannot_hand_over
  other

  @@map("order_decline_reason")
}

// Who canceled an order (new): 00 §4 lists the four who may.
// The consumer and vendor labels name them (02 §4.1).
enum OrderCanceledBy {
  consumer
  vendor
  staff
  system

  @@map("order_canceled_by")
}

// How an order's delivery fee was set (00 §4, Delivery fee): our distance
// formula (staff_maxim) or the courier's own quote (grabexpress).
enum DeliveryFeeBasis {
  formula
  courier_quote

  @@map("delivery_fee_basis")
}

enum OrderPaymentProvider {
  maya

  @@map("order_payment_provider")
}

enum OrderPaymentStatus {
  pending
  paid
  expired
  failed
  refunded

  @@map("order_payment_status")
}

// maxim_business is reserved: the value exists, nothing books with it yet.
// test_courier (B8): books and moves on its own, test mode only (03 §3.8).
enum DeliveryProvider {
  staff_maxim
  grabexpress
  maxim_business
  test_courier

  @@map("delivery_provider")
}

enum DeliveryStatus {
  pending
  booking
  booked
  rider_assigned
  picked_up
  delivered
  needs_staff
  canceled
  failed

  @@map("delivery_status")
}

// Where a delivery log row came from (new).
enum DeliveryEventKind {
  webhook
  job
  staff_action
  staff_note

  @@map("delivery_event_kind")
}
```

`order_canceled_by` (new) is the Postgres enum for `orders.canceled_by` (2.7). `order_payment_provider` (new) is the Postgres enum for `order_payments.provider`, whose only value 00 names is `maya` (00-overview.md §4; it was `paymongo` until the founders chose Maya on 2026-11-29). `delivery_event_kind` (new) is the "webhook, provider call and staff action" of 00-overview.md §4, with `job` for runs of our own jobs (and the provider calls they make) and `staff_note` for staff notes and claims that change no status.

**Active delivery statuses** (00 §4, used in indexes and checks): `pending`, `booking`, `needs_staff`, `booked`, `rider_assigned`, `picked_up`, that is every value except `delivered`, `canceled` and `failed`. **Ended:** `delivered`, `canceled`, `failed`.

### 2.3 Changes to existing tables and enums

**`events.slot_price_visibility`**

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| slot_price_visibility | slot_price_visibility | not null | `approved_vendors` | Who sees slot prices (section 4). Organizer events only in practice: a pop-up has no slots (data-model.md:465) |

Prisma, after `slotMode` (schema:441):

```prisma
  // Who sees slot prices (docs/event-shop/01-data-and-api.md §4). New events
  // default to approved_vendors (CR-11); events from before the prototype
  // were set to all_vendors by the migration.
  slotPriceVisibility   SlotPriceVisibility @default(approved_vendors) @map("slot_price_visibility")
```

Migration note: `prisma migrate dev` writes one `ADD COLUMN ... DEFAULT 'approved_vendors'`, which would give existing events the new default. Edit the generated SQL by hand, as `migrations/20261118090000_popup_events/migration.sql:22-28` does for its backfills:

```sql
CREATE TYPE "slot_price_visibility" AS ENUM ('all_vendors', 'approved_vendors');
-- Existing events keep today's behaviour; new ones default to approved_vendors (CR-11).
ALTER TABLE "events" ADD COLUMN "slot_price_visibility" "slot_price_visibility" NOT NULL DEFAULT 'all_vendors';
ALTER TABLE "events" ALTER COLUMN "slot_price_visibility" SET DEFAULT 'approved_vendors';
```

**`events.ordering_enabled` and `vendor_profiles.orders_enabled_at`** (00 §4)

| Table | Column | Type | Null | Default | Notes |
|---|---|---|---|---|---|
| events | ordering_enabled | boolean | not null | `true` | The organizer's switch. Off: nobody can order at the event (5.8). Existing events get `true` |
| vendor_profiles | orders_enabled_at | timestamptz | null | | Set when the vendor turns on ordering and accepts the Vendor Terms, which say their name, phone and booth location go to the courier and rider, and that they may use a buyer's number only for that order (5.5, 00 §4). Null: the vendor doesn't take orders, and their products show as "Buy at the booth" |

**The venue's location fields** (00 §4: the venue uses the same location fields as addresses). `events.latitude` and `longitude` already exist as `numeric(9,6)` (schema:422-423), so 6 decimals.

| Table | Column | Type | Null | Default | Notes |
|---|---|---|---|---|---|
| events | landmark | text | null | | Up to 120. What a rider looks for at the venue, typed by the organizer |
| events | barangay | text | null | | From the venue pin by the barangay lookup (5.3), whenever the pin is saved. Never typed |
| events | barangay_psgc_code | text | null | | The barangay's 10-digit PSGC code, from the same lookup |
| events | plus_code | text | null | | Computed from the venue pin (5.3) whenever it is saved |

The organizer sets the venue pin on the Details tab with `PUT /api/organizer/events/:id/venue-pin` (`venuePinSchema`: `latitude`, `longitude`, `landmark` up to 120, `pinConfirmed: true`), guarded like the other setup saves (`ownEvent`). The API works out the barangay, its PSGC code and the Plus Code from the pin (5.3) and refuses a pin outside `DELIVERY_AREA_CITIES` with 400 "Put the pin inside Davao City". The setup answers it as `details.venuePin` (built in B3a).

**`file_purpose`** (schema:218-230): add `product_photo` and `delivery_evidence`.

```sql
ALTER TYPE "file_purpose" ADD VALUE 'product_photo';
ALTER TYPE "file_purpose" ADD VALUE 'delivery_evidence';
```

The same migration must not insert rows using these values: Postgres can't use a value added in the same transaction (inferred; every existing `ADD VALUE` migration only adds, for example `migrations/20261118090000_popup_events/migration.sql:11-13`). Code that must change with them:

| Where | Change |
|---|---|
| `shared/files.ts:8-18` | Add both to `uploadPurposeSchema` |
| `shared/files.ts:23-39` | `product_photo: { maxBytes: 10 * MB, label: 'Product photo' }` (public bucket). `delivery_evidence: { maxBytes: 10 * MB, label: 'Delivery evidence', private: true }` (images only, no PDF) |
| `src/files/process-image.ts:10` | `resize` is a `Record<UploadPurpose, ...>`, so it needs an entry per new purpose. `product_photo`: `{ width: 800, height: 800, fit: 'inside', withoutEnlargement: true }` (proposed). The `vendor_photo` entry is 1600 px, too heavy for a grid of tiles on a slow phone connection (02 P3), while 800 px still fills the product sheet on a 390 px phone at 2x. Like every purpose it is re-encoded as WebP (process-image.ts:95). `delivery_evidence` uses the `vendor_photo` entry (proposed) |
| `src/files/files.service.ts:33-43` | `needsRole.product_photo = 'vendor'`. `delivery_evidence` needs `users.is_admin`, which `needsRole` can't express: `ask()` (files.service.ts:54) loads the user and refuses a non-admin with 403 "Only Creavent staff can upload this" |
| `src/files/files.service.ts:298-329` | No change: admins and the uploader already pass `canOpen` (files.service.ts:299), and nobody else may open `delivery_evidence` |
| `src/jobs/cleanup.ts:20-30` | Add `productPhotos: { none: {} }` and `deliveryEvidenceOf: { none: {} }` to `unused`, so a removed file still pointed to is kept |

**`notification_type`** (schema:865-889): add the 12 values of section 7, one `ALTER TYPE "notification_type" ADD VALUE '...';` each, as `migrations/20261115044332_payment_proofs/migration.sql:12-14` does. `src/notifications/templates/render-email.tsx:421` checks `templates` with `satisfies Record<NotificationType, unknown>`, so the build fails until each new type has a template. That is the reminder to write them.

**`ORD-0001` references:** no separate sequence. `orders.number` is a `SERIAL` with a unique index, exactly like `reports.number` (schema:960-961; `migrations/20261117090000_reports/migration.sql:23, 45`). Add `orderNumber(n)` to `shared/orders.ts`, a copy of `reportNumber` (`shared/reports.ts:24-27`) with the `ORD-` prefix. Numbers past 9999 simply get longer. The test reset already restarts it (`test/integration/db.ts:23-25` truncates with `RESTART IDENTITY`).

### 2.4 `products`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | `gen_random_uuid()` via Prisma | PK |
| vendor_profile_id | uuid | not null | | FK `vendor_profiles(id)` ON DELETE RESTRICT |
| name | text | not null | | 1 to 80 characters (app check) |
| description | text | null | | Up to 500 characters (app check) |
| price | numeric(10,2) | not null | | Check `price > 0` |
| currency | char(3) | not null | `'PHP'` | |
| category_id | uuid | not null | | FK `categories(id)` ON DELETE RESTRICT. One of the vendor's own categories (`vendor_profile_categories`) and active, checked by the app (proposed) |
| is_active | boolean | not null | `true` | Off: hidden from the market page |
| sold_out_until | timestamptz | null | | "Sold out today" sets it to the next Manila midnight. Sold out while `sold_out_until > now()`, so no job clears it |
| sort_order | int | not null | | Set to max + 1 on create |
| deleted_at | timestamptz | null | | Soft delete: order items point here |
| created_at, updated_at | timestamptz | not null | | |

Indexes: `CREATE INDEX "products_vendor_live_idx" ON "products" ("vendor_profile_id", "sort_order") WHERE "deleted_at" IS NULL;` and the Prisma `@@index([categoryId])`.

Limits (app checks, proposed): 100 live products per vendor, 4 photos per product.

```prisma
// A vendor's catalog item (docs/event-shop/00-overview.md §4). Not per event:
// the market page shows the catalog of each vendor with a reserved slot.
model Product {
  id              String    @id @default(uuid()) @db.Uuid
  vendorProfileId String    @map("vendor_profile_id") @db.Uuid
  name            String
  description     String?
  price           Decimal   @db.Decimal(10, 2)
  currency        String    @default("PHP") @db.Char(3)
  categoryId      String    @map("category_id") @db.Uuid
  isActive        Boolean   @default(true) @map("is_active")
  soldOutUntil    DateTime? @map("sold_out_until") @db.Timestamptz
  sortOrder       Int       @map("sort_order")
  deletedAt       DateTime? @map("deleted_at") @db.Timestamptz
  createdAt       DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt       DateTime  @updatedAt @map("updated_at") @db.Timestamptz

  vendorProfile VendorProfile  @relation(fields: [vendorProfileId], references: [id])
  category      Category       @relation(fields: [categoryId], references: [id])
  photos        ProductPhoto[]
  orderItems    OrderItem[]

  @@index([categoryId])
  @@map("products")
}
```

Name clash to avoid: `VendorProfile` already has a text field `products` (schema:314). Call the new relation field `catalog` on `VendorProfile`.

**Orderable** (00-overview.md §4): `is_active` and `deleted_at IS NULL` and not sold out and the category's slug not in `ORDER_EXCLUDED_CATEGORY_SLUGS`. Products in excluded categories, and products of vendors whose `orders_enabled_at` is null, still show on the market page, marked "Buy at the booth", with no add-to-basket (00 §4).

### 2.5 `product_photos`

Modelled on `vendor_profile_photos` (schema:343-354).

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| product_id | uuid | not null | | FK `products(id)` ON DELETE CASCADE, as schema:350 |
| file_id | uuid | not null | | FK `files(id)` ON DELETE RESTRICT. Purpose `product_photo`, attached with `assertAttachable` (`src/files/files.service.ts:334-351`) |
| sort_order | int | not null | | 0 is the main photo |
| created_at | timestamptz | not null | | |

Indexes: `@@index([productId])`, `@@index([fileId])` (the cleanup job's `none` filter reads it).

```prisma
model ProductPhoto {
  id        String   @id @default(uuid()) @db.Uuid
  productId String   @map("product_id") @db.Uuid
  fileId    String   @map("file_id") @db.Uuid
  sortOrder Int      @map("sort_order")
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz

  product Product @relation(fields: [productId], references: [id], onDelete: Cascade)
  file    File    @relation(fields: [fileId], references: [id])

  @@index([productId])
  @@index([fileId])
  @@map("product_photos")
}
```

Replacing or removing a photo calls `retireFiles` (`src/files/files.service.ts:356-370`), as vendor photos do (`src/onboarding/onboarding.service.ts:129-130`).

### 2.6 `delivery_addresses`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| user_id | uuid | not null | | FK `users(id)` ON DELETE CASCADE |
| label | text | null | | "Home", up to 30 characters |
| recipient_name | text | not null | | Up to 100 |
| phone | text | not null | | `+639XXXXXXXXX`, parsed with `phoneSchema` (`shared/onboarding.ts:9-15`) |
| address_line | text | not null | | Up to 200 |
| landmark | text | not null | | Up to 120, for example "beside the green gate, near Purok 5 chapel". Required (proposed): staff search it in Maxim (00 §4, staff handoff) |
| barangay | text | not null | | From the pin by the barangay lookup (5.3), never typed, so the stored text is our own data (00 §4) |
| barangay_psgc_code | text | not null | | The barangay's 10-digit PSGC code, from the same lookup |
| city | text | not null | | The barangay's city, from the same lookup. One of `DELIVERY_AREA_CITIES` |
| latitude | numeric(9,6) | not null | | The map pin, 6 decimals (00 §4: at least 6). Same type as `events.latitude` (schema:422) |
| longitude | numeric(9,6) | not null | | |
| plus_code | text | not null | | The full Plus Code of the pin, computed locally (5.3) |
| pin_source | address_pin_source | not null | | (new enum) How the pin was last set: `gps` ("Use my location"), `search` (a place picked in search), `drag` (the consumer moved the map) |
| gps_accuracy_m | int | null | | The browser's reported accuracy in metres, rounded up. Only when `pin_source` is `gps` |
| pin_confirmed_at | timestamptz | not null | | When the consumer confirmed the pin. Every save needs it (00 §4: the consumer always confirms or drags the pin) |
| google_place_id | text | null | | The place picked in search, when there is one. Optional |
| notes | text | null | | Notes for the rider, up to 300 |
| is_default | boolean | not null | `false` | |
| deleted_at | timestamptz | null | | Set by a delete, which keeps the row and clears every personal field in the same step (00 §4, retention) |
| created_at, updated_at | timestamptz | not null | | |

Checks and indexes:

```sql
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_coordinates_check"
  CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180);
-- At most one default per user, among addresses not deleted.
CREATE UNIQUE INDEX "delivery_addresses_one_default_key" ON "delivery_addresses" ("user_id") WHERE "is_default" AND "deleted_at" IS NULL;
-- A GPS accuracy only for a GPS pin.
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_gps_accuracy_check"
  CHECK ("gps_accuracy_m" IS NULL OR ("pin_source" = 'gps' AND "gps_accuracy_m" >= 0));
```

`address_pin_source` (new) is `CREATE TYPE "address_pin_source" AS ENUM ('gps', 'search', 'drag');`, a Prisma enum `AddressPinSource` mapped like the others (2.2).

**Open (04 §5 Q16a, lawyer list):** Google's terms limit storing Google-derived coordinates to 30 days, and it's unclear whether a pin the consumer drags on a Google map counts (00 §4). Until a lawyer answers, saved addresses keep their pins as 9.3 says.

Plus `@@index([userId])`. At most 10 per user, not counting deleted ones (app check, proposed). The city must be in `DELIVERY_AREA_CITIES` (00 §4, 5.3).

Deleting an address keeps the row and clears every personal field at once (00 §4, retention): `label`, `recipient_name`, `phone`, `address_line`, `landmark`, `barangay`, `barangay_psgc_code`, `city`, `latitude`, `longitude`, `plus_code`, `gps_accuracy_m`, `google_place_id` and `notes` become null and `is_default` false. So those columns are nullable, and a check (`delivery_addresses_personal_fields_check`) keeps the ones marked not null above filled while `deleted_at` is null, and all of them empty once it is set. No row points to an address, because each order copies it into `orders.dropoff_snapshot` (2.7), so deleting one changes no order.

### 2.7 `orders`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| number | int (SERIAL) | not null | sequence | Unique. Shown as `ORD-0001` |
| event_id | uuid | not null | | FK `events(id)` RESTRICT. Equals the slot assignment's `event_id` (app check) |
| slot_assignment_id | uuid | not null | | FK `slot_assignments(id)` RESTRICT. `reserved` at placement |
| vendor_profile_id | uuid | not null | | FK `vendor_profiles(id)` RESTRICT. Equals the assignment's vendor (app check) |
| consumer_user_id | uuid | not null | | FK `users(id)` RESTRICT |
| status | order_status | not null | `'placed'` | |
| subtotal | numeric(10,2) | not null | | Sum of `order_items.line_total` |
| delivery_fee | numeric(10,2) | not null | | The fee quoted at placement (5.8), locked: later config changes never change it (00 §4) |
| delivery_distance_km | numeric(6,2) | not null | | The distance the fee was worked out from (5.8): the straight-line distance from the venue's pin to the drop-off pin, times `DELIVERY_ROAD_FACTOR`. Locked at placement |
| delivery_fee_basis | delivery_fee_basis | not null | | `formula` (`staff_maxim`) or `courier_quote` (`grabexpress`), 00 §4. Locked at placement |
| commission_rate | numeric(5,4) | not null | | `ORDER_COMMISSION_RATE` copied at placement |
| commission_amount | numeric(10,2) | not null | | `subtotal * commission_rate`, rounded half up to centavos |
| total | numeric(10,2) | not null | | `subtotal + delivery_fee`, what the consumer pays |
| currency | char(3) | not null | `'PHP'` | |
| pickup_snapshot | jsonb | null | | Copied at placement (section 9 lists the keys). Null after retention |
| dropoff_snapshot | jsonb | null | | Copied from the address at placement. Null after retention |
| decline_reason | order_decline_reason | null | | Set when declined |
| decline_note | text | null | | Up to 300. Required when the reason is `other`. Shown to the consumer |
| fail_reason | text | null | | (new) Staff's reason when they close the order as `failed`. Up to 500 |
| cancel_reason | text | null | | (new) Why the vendor, staff or the system canceled it (00 §4: the vendor cancels with a reason). Up to 300. Null when the consumer cancels |
| canceled_by | order_canceled_by | null | | (new) Who canceled it: `consumer`, `vendor`, `staff` or `system`. Set exactly when the status is `canceled`. The consumer and vendor labels name them (02 §4.1); `cancel_reason` alone can't tell a vendor from staff |
| courier_consent_at | timestamptz | not null | | Records that the checkout's privacy notice was shown when the order was placed (00 §4). Not consent under the law: the basis is the contract. Set by the API at placement |
| accept_by | timestamptz | not null | | `placed_at + ORDER_ACCEPT_MINUTES` |
| pay_by | timestamptz | null | | `accepted_at + ORDER_PAY_MINUTES`, set on accept. Moved once by `ORDER_PAY_EXTENSION_MINUTES` when the consumer extends (5.4) |
| pay_extended_at | timestamptz | null | | When the consumer took the one payment extension (00 §4, payment window). Set once, never cleared |
| placed_at | timestamptz | not null | `now()` | |
| accepted_at, declined_at, expired_at, canceled_at, paid_at, payment_expired_at, completed_at, failed_at | timestamptz | null | | (new names) One per status, set by its action (3.2). Each status is reached at most once, so these are the order's history |
| created_at, updated_at | timestamptz | not null | | |

What the vendor would receive (subtotal minus commission) is worked out, not stored (00-overview.md §4, money in an order).

Migration note: `delivery_distance_km` and `delivery_fee_basis` are created with the table in the `orders_and_delivery` migration (2.13), together with `CREATE TYPE "delivery_fee_basis" AS ENUM ('formula', 'courier_quote');`. No order exists before it, so neither column needs a default or a backfill: placing an order always sets both (5.4).

Checks and indexes:

```sql
ALTER TABLE "orders" ADD CONSTRAINT "orders_money_check" CHECK (
  "subtotal" > 0 AND "delivery_fee" >= 0 AND "delivery_distance_km" >= 0
  AND "commission_rate" >= 0 AND "commission_rate" < 1
  AND "commission_amount" >= 0 AND "commission_amount" <= "subtotal"
  AND "total" = "subtotal" + "delivery_fee"
);
-- A reason exactly when declined, and a note when the reason is "other".
ALTER TABLE "orders" ADD CONSTRAINT "orders_decline_check" CHECK (
  ("status" = 'declined') = ("decline_reason" IS NOT NULL)
  AND ("decline_reason" IS DISTINCT FROM 'other' OR "decline_note" IS NOT NULL)
);
-- pay_by exists from acceptance on.
ALTER TABLE "orders" ADD CONSTRAINT "orders_pay_by_check" CHECK (("accepted_at" IS NULL) = ("pay_by" IS NULL));
-- The payment extension exists only after acceptance.
ALTER TABLE "orders" ADD CONSTRAINT "orders_pay_extended_check" CHECK ("pay_extended_at" IS NULL OR "accepted_at" IS NOT NULL);
ALTER TABLE "orders" ADD CONSTRAINT "orders_fail_check" CHECK (("status" = 'failed') = ("fail_reason" IS NOT NULL));
-- Who canceled, exactly when canceled.
ALTER TABLE "orders" ADD CONSTRAINT "orders_canceled_by_check" CHECK (("status" = 'canceled') = ("canceled_by" IS NOT NULL));
-- One waiting order per consumer per booth: stops double taps on Place order.
CREATE UNIQUE INDEX "orders_one_placed_per_booth_key" ON "orders" ("consumer_user_id", "slot_assignment_id") WHERE "status" = 'placed';
-- For the expire-orders job.
CREATE INDEX "orders_accept_by_idx" ON "orders" ("accept_by") WHERE "status" = 'placed';
CREATE INDEX "orders_pay_by_idx" ON "orders" ("pay_by") WHERE "status" = 'accepted';
```

```prisma
// One consumer's order from one booth at one event (docs/event-shop/00-overview.md §4).
// Shown as ORD-0042, from `number`, like reports (RPT-0142).
model Order {
  id                 String              @id @default(uuid()) @db.Uuid
  number             Int                 @unique @default(autoincrement())
  eventId            String              @map("event_id") @db.Uuid
  slotAssignmentId   String              @map("slot_assignment_id") @db.Uuid
  vendorProfileId    String              @map("vendor_profile_id") @db.Uuid
  consumerUserId     String              @map("consumer_user_id") @db.Uuid
  status             OrderStatus         @default(placed)
  subtotal           Decimal             @db.Decimal(10, 2)
  deliveryFee        Decimal             @map("delivery_fee") @db.Decimal(10, 2)
  deliveryDistanceKm Decimal             @map("delivery_distance_km") @db.Decimal(6, 2)
  deliveryFeeBasis   DeliveryFeeBasis    @map("delivery_fee_basis")
  commissionRate     Decimal             @map("commission_rate") @db.Decimal(5, 4)
  commissionAmount   Decimal             @map("commission_amount") @db.Decimal(10, 2)
  total              Decimal             @db.Decimal(10, 2)
  currency           String              @default("PHP") @db.Char(3)
  // Copied at placement. Set to null by the retention job.
  pickupSnapshot     Json?               @map("pickup_snapshot")
  dropoffSnapshot    Json?               @map("dropoff_snapshot")
  declineReason      OrderDeclineReason? @map("decline_reason")
  declineNote        String?             @map("decline_note")
  failReason         String?             @map("fail_reason")
  cancelReason       String?             @map("cancel_reason")
  canceledBy         OrderCanceledBy?    @map("canceled_by")
  courierConsentAt   DateTime            @map("courier_consent_at") @db.Timestamptz
  acceptBy           DateTime            @map("accept_by") @db.Timestamptz
  payBy              DateTime?           @map("pay_by") @db.Timestamptz
  payExtendedAt      DateTime?           @map("pay_extended_at") @db.Timestamptz
  placedAt           DateTime            @default(now()) @map("placed_at") @db.Timestamptz
  acceptedAt         DateTime?           @map("accepted_at") @db.Timestamptz
  declinedAt         DateTime?           @map("declined_at") @db.Timestamptz
  expiredAt          DateTime?           @map("expired_at") @db.Timestamptz
  canceledAt         DateTime?           @map("canceled_at") @db.Timestamptz
  paidAt             DateTime?           @map("paid_at") @db.Timestamptz
  paymentExpiredAt   DateTime?           @map("payment_expired_at") @db.Timestamptz
  completedAt        DateTime?           @map("completed_at") @db.Timestamptz
  failedAt           DateTime?           @map("failed_at") @db.Timestamptz
  createdAt          DateTime            @default(now()) @map("created_at") @db.Timestamptz
  updatedAt          DateTime            @updatedAt @map("updated_at") @db.Timestamptz

  event          Event          @relation(fields: [eventId], references: [id])
  slotAssignment SlotAssignment @relation(fields: [slotAssignmentId], references: [id])
  vendorProfile  VendorProfile  @relation(fields: [vendorProfileId], references: [id])
  consumer       User           @relation("OrderConsumer", fields: [consumerUserId], references: [id])
  items          OrderItem[]
  payment        OrderPayment?
  deliveries     Delivery[]

  @@index([vendorProfileId, status, placedAt])
  @@index([consumerUserId, placedAt])
  @@index([eventId, status])
  @@map("orders")
}
```

### 2.8 `order_items`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| order_id | uuid | not null | | FK `orders(id)` ON DELETE CASCADE |
| product_id | uuid | not null | | FK `products(id)` RESTRICT (products are only soft-deleted) |
| name_snapshot | text | not null | | The product name at placement |
| unit_price | numeric(10,2) | not null | | The product price at placement, locked like `slot_assignments.price_locked` (schema:726-728) |
| quantity | int | not null | | 1 to 20 (proposed) |
| line_total | numeric(10,2) | not null | | `unit_price * quantity` |
| created_at | timestamptz | not null | | Rows never change, so no `updated_at` (data-model.md:22) |

```sql
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_amounts_check" CHECK (
  "unit_price" > 0 AND "quantity" BETWEEN 1 AND 20 AND "line_total" = "unit_price" * "quantity"
);
```

Prisma: `@@unique([orderId, productId])` (one line per product), `@@index([productId])`. At most 20 lines per order (app check, proposed).

### 2.9 `order_payments`

One row per order (00 §4: `order_id` unique, one payment record per order). `accept` inserts it as `pending` with `amount = total` (3.2). The consumer's **Pay** makes the Maya checkout and stores its fields (5.4, 03 §2.2).

**Attempts (B5, the data model choice).** Maya makes a failed or cancelled checkout final, so "Try again" needs a new checkout (03 §2.3). The smallest change that supports it: the row keeps the order's money and its status, and **each attempt replaces the provider fields** (`provider_reference`, `provider_checkout_id`, `checkout_url`, `provider_status`) with the new checkout's. Chosen over an attempts table because:
- a new checkout is made only once Maya has said the old one is final, so an old checkout can never turn paid, and nothing needs to find a payment by an old id (a webhook for one is ignored, 03 §2.4.4)
- one row per order keeps 00 §4's "one payment record per order", the unique `order_id`, the amount check, and staff's "needs a refund" query as they were
- the trail of attempts is in the logs and in `payment_webhook_events`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK. Sent to Maya as `metadata.orderPaymentId` (03 §2.2) |
| order_id | uuid | not null | | FK `orders(id)` RESTRICT. Unique |
| provider | order_payment_provider | not null | `'maya'` | |
| status | order_payment_status | not null | `'pending'` | |
| amount | numeric(10,2) | not null | | Equals `orders.total`. Check `amount > 0` |
| currency | char(3) | not null | `'PHP'` | |
| provider_reference | text | null | | (new) The current checkout's `requestReferenceNumber`, a fresh UUID per attempt, set before the create call so a create that timed out can be found by it (03 §2.2). Unique |
| provider_checkout_id | text | null | | Maya's `checkoutId`, which is also its payment id. Set once the checkout exists |
| checkout_url | text | null | | Where the consumer pays (00 §4). Stored as Maya returns it, only on a sandbox payment host (03 §2.2, §2.7) |
| provider_status | text | null | | (new) Maya's status of the current checkout when we last read it, for example `PENDING_TOKEN` or `AUTHENTICATING` (03 §2.4.6). Text: Maya decides the values |
| method | text | null | | Maya's `fundSource.type` (for example `card`, `paymaya`). Text, not an enum, because the provider decides the values (03) |
| checked_at | timestamptz | null | | (new) When we last asked Maya. Limits the consumer's check to once every 5 seconds, and the job checks a checkout not asked for a minute (03 §2.4.6) |
| paid_at, failed_at, expired_at, refunded_at | timestamptz | null | | (new) One per status. `failed_at` is cleared when Try again starts a new attempt |
| created_at, updated_at | timestamptz | not null | | |

`provider_payment_id` and `failure_reason` (in this file before Maya) are gone: Maya's checkout id is its payment id, and `provider_status` says why an attempt failed.

```sql
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_amount_check" CHECK ("amount" > 0);
-- One payment record per order (00 §4).
CREATE UNIQUE INDEX "order_payments_order_id_key" ON "order_payments" ("order_id");
-- Webhooks and checks find the row by the current checkout; each attempt's reference is unique.
CREATE UNIQUE INDEX "order_payments_checkout_key" ON "order_payments" ("provider", "provider_checkout_id") WHERE "provider_checkout_id" IS NOT NULL;
CREATE UNIQUE INDEX "order_payments_reference_key" ON "order_payments" ("provider_reference") WHERE "provider_reference" IS NOT NULL;
```

Prisma: `orderId` is `@unique`, plus `@@index([status, createdAt])`. Migration `20261129140000_order_payments` (B5) also adds `orders.pay_by`, `pay_extended_at`, `paid_at` and `payment_expired_at` with their checks (2.7), and gives orders accepted before it existed (local B4 runs) a `pay_by` and a `pending` payment, so the job ends them.

The unused fee columns on `payments` (schema:790-794) are not reused: they belong to slot payments, one to one with an assignment (research §1.4).

**`payment_webhook_events`** (00 §4). Every Maya webhook for one of our checkouts is applied once per event id (5.6, 03 §2.4.4). Webhooks for other key holders' payments are not stored.

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| provider | order_payment_provider | not null | `'maya'` | |
| provider_event_id | text | not null | | `<payment id>:<status>`: Maya sends no event id, and says to deduplicate by payment `id` and `status` (03 §2.4.4). Unique |
| type | text | not null | | Maya's `status`, for example `PAYMENT_SUCCESS` |
| payload | jsonb | not null | | The event as received |
| received_at | timestamptz | not null | `now()` | |
| processed_at | timestamptz | null | | Set when the event was applied, in the same transaction |

```sql
CREATE UNIQUE INDEX "payment_webhook_events_event_key" ON "payment_webhook_events" ("provider_event_id");
```

### 2.10 `deliveries`

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK. API providers get `ORD-0001-<attempt>` as our reference instead (03 §7.3) |
| order_id | uuid | not null | | FK `orders(id)` RESTRICT. At most one active row per order (index below). Rebooking ends the old row and makes a new one (00 §4) |
| provider | delivery_provider | not null | | `DELIVERY_PROVIDER` when the row is created, or the provider staff chose when rebooking. Never changes on a row. Never `maxim_business` while it is reserved (app check, section 8) |
| status | delivery_status | not null | `'pending'` | |
| external_ref | text | null | | The provider's booking id, or the Maxim booking reference staff type in |
| quote_amount | numeric(10,2) | null | | The fee the consumer was charged: `orders.delivery_fee`, locked at placement (00 §4). The provider's booking price goes in `fare_amount` |
| fare_amount | numeric(10,2) | null | | What Creavent paid the courier (staff enter it for Maxim; the API reports it for GrabExpress) |
| rider_name, rider_phone, vehicle_plate, tracking_url | text | null | | Rider phone stored as given by the provider. Null after retention |
| attempts | int | not null | `0` | Booking attempts by the job |
| last_error | text | null | | The last provider error, shown to staff |
| claimed_by_user_id | uuid | null | | FK `users(id)` SET NULL. The staff member who claimed it to book it (00 §4, 3.4) |
| claimed_at | timestamptz | null | | When they claimed it |
| booked_at | timestamptz | null | | |
| rider_assigned_at, picked_up_at | timestamptz | null | | (new) For H4 "time from payment to a rider being assigned" |
| delivered_at | timestamptz | null | | |
| canceled_at, failed_at | timestamptz | null | | (new) |
| created_at, updated_at | timestamptz | not null | | |

```sql
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_amounts_check" CHECK (
  ("quote_amount" IS NULL OR "quote_amount" >= 0) AND ("fare_amount" IS NULL OR "fare_amount" >= 0) AND "attempts" >= 0
);
-- At most one active delivery per order (00 §4). After a canceled or
-- failed one, staff can book again with a new row.
CREATE UNIQUE INDEX "deliveries_one_active_per_order_key" ON "deliveries" ("order_id") WHERE "status" NOT IN ('delivered', 'canceled', 'failed');
-- Webhooks find the delivery by the provider's id.
CREATE UNIQUE INDEX "deliveries_external_ref_key" ON "deliveries" ("provider", "external_ref") WHERE "external_ref" IS NOT NULL;
```

Prisma: `@@index([orderId])`, `@@index([status, updatedAt])` (the staff console and the refresh job).

### 2.11 `delivery_events`

Append-only, like `audit_logs` (schema:993-995). Every status change, webhook, job run and staff note writes one row.

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| delivery_id | uuid | not null | | FK `deliveries(id)` ON DELETE CASCADE |
| kind | delivery_event_kind | not null | | |
| from_status, to_status | delivery_status | null | | Both null for a note, or a webhook that changed nothing |
| actor_user_id | uuid | null | | FK `users(id)` SET NULL. The staff member, null for webhooks and jobs |
| provider_event_id | text | null | | The provider's event id, or the dedupe key 03 §3.7 builds when the provider sends none, for duplicates |
| payload | jsonb | null | | The webhook body, or the job's request and response, with secrets removed |
| note | text | null | | Staff note, or why a webhook was ignored |
| evidence_file_id | uuid | null | | (new) FK `files(id)` SET NULL. Purpose `delivery_evidence`, for example a screenshot of the Maxim booking. At most one file per row (00 §4): several screenshots write several rows |
| created_at | timestamptz | not null | | No `updated_at`: rows never change |

```sql
CREATE UNIQUE INDEX "delivery_events_provider_event_key" ON "delivery_events" ("delivery_id", "provider_event_id") WHERE "provider_event_id" IS NOT NULL;
```

Prisma: `@@index([deliveryId, createdAt])`, `@@index([evidenceFileId])`.

### 2.12 Relations to add on existing models

Prisma needs the other side of each relation:

| Model | Field |
|---|---|
| `User` (schema:48-93) | `deliveryAddresses DeliveryAddress[]`, `orders Order[] @relation("OrderConsumer")`, `deliveryEvents DeliveryEvent[]`, `claimedDeliveries Delivery[]` |
| `VendorProfile` (schema:309-330) | `catalog Product[]` (not `products`, see 2.4), `orders Order[]` |
| `Category` (schema:273-288) | `products Product[]` |
| `Event` (schema:405-481) | `orders Order[]` |
| `SlotAssignment` (schema:720-752) | `orders Order[]` |
| `File` (schema:239-269) | `productPhotos ProductPhoto[]`, `deliveryEvidenceOf DeliveryEvent[]` |

### 2.13 Migrations

Four migrations, so F1 can ship alone. Name them `<timestamp>_<name>` like the existing ones (`migrations/20261118090000_popup_events`):
1. `slot_price_visibility`: the enum and column of 2.3, with the hand-edited default.
2. `products`: `file_purpose` values, `products` and `product_photos`.
3. `consumer_addresses` (B3a): `address_pin_source`, `delivery_addresses` and the venue location columns (2.3).
4. `orders_and_delivery`: `events.ordering_enabled`, `vendor_profiles.orders_enabled_at`, the order (with `delivery_fee_basis`), payment (with `payment_webhook_events`) and delivery enums and tables, their checks and partial indexes, and the 12 `notification_type` values.

No existing row needs a value except `events.slot_price_visibility` (2.3).

B7 adds a fifth, `market_view_counts` (2.14).

B8 adds a sixth, `20261201090000_test_courier`: the `delivery_provider` value `test_courier` (`ALTER TYPE ... ADD VALUE`), and on `deliveries` the `attempts` column (int, not null, default 0, checked `>= 0` as `deliveries_attempts_check`) and `canceled_at` (2.10), which the booking job and Book it by hand instead use. Existing rows keep `attempts` 0. No other column of 2.10 that B6 left out is added.

### 2.14 `market_view_counts` (B7)

H1's daily view counter (00 §1). One row per market page and Manila day, and one per product, market and day. It stores counts only: no user, session, address or user agent.

| Column | Postgres type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | not null | | PK |
| day | date | not null | | The Manila calendar day (`(now() AT TIME ZONE 'Asia/Manila')::date`) |
| event_id | uuid | not null | | FK `events(id)` ON DELETE CASCADE. Only a draft is ever deleted, and a draft has no market page |
| product_id | uuid | null | | FK `products(id)` ON DELETE CASCADE. Null: visits to the market page. Set: that product's sheet opened at this market |
| count | int | not null | | Opens that day. Not unique people: one person opening the page twice counts twice |

```sql
-- One counter per market page and day, and one per product, market and day. INSERT ... ON CONFLICT adds to them.
CREATE UNIQUE INDEX "market_view_counts_page_key" ON "market_view_counts" ("event_id", "day") WHERE "product_id" IS NULL;
CREATE UNIQUE INDEX "market_view_counts_product_key" ON "market_view_counts" ("event_id", "product_id", "day") WHERE "product_id" IS NOT NULL;
ALTER TABLE "market_view_counts" ENABLE ROW LEVEL SECURITY;
```

Two partial indexes rather than one `NULLS NOT DISTINCT` index: Prisma doesn't know that option and its next migration would drop the index, while it leaves partial indexes alone (2.1). Migration `20261130120000_market_view_counts`, with row level security on like every table in `public` (`20261205090000_rls_and_api_role` turns it on for the rest).

**What counts** (02 P3's acceptance line, 5.2): the web page sends one count after it renders in a browser: the market page (`/events/:slug/shop`) each time it opens, and a product sheet each time it opens on a booth page (by a tap, or a link with `?product=`). Server renders, link prefetches and crawlers that don't run JavaScript never count. Filters and searches on the market page don't count again. The booth page itself doesn't count as a market visit.

## 3. Status-change functions

### 3.1 The pattern

Each function copies `changeApplicationStatus` (`src/applications/application-status.ts:6-40`):
- one `actions` record listing `from`, `to` and a refusal message per action (application-status.ts:9-15);
- a check that `input.from` is allowed, then an `updateMany` that only matches the expected status, so two changes at once can't both win, and a 409 when nothing matched (application-status.ts:26-31);
- an audit row with `{ status: { from, to } }` (application-status.ts:32-39).

Three differences, each for a reason:
- **`actorUserId` may be null.** Jobs and webhooks have no user. Then no audit row is written, as the hourly completion job writes none (`src/events/event-status.ts:64-66`, `src/events/complete-events.ts:8-16`). The order's per-status timestamps (2.7) and `delivery_events` keep the history instead.
- **The action table also names the timestamp column** the action sets, so callers can't forget it.
- **The function runs the side effects itself** (emails, jobs, the next status change), in the caller's transaction. The application functions leave emails to their one caller (for example `src/applications/vendor-applications.service.ts:149`). These functions have several callers each (an endpoint, a webhook, a job), so the effects live in one place. They take `{ outbox: OutboxService; boss: BossService }`. Jobs are sent in the transaction with `{ db: fromPrisma(tx) }`, exactly as `src/notifications/outbox.service.ts:23-32` sends the email job.

Files: `src/orders/order-status.ts`, `src/orders/order-payment-status.ts`, `src/deliveries/delivery-status.ts`.

### 3.2 `changeOrderStatus`

```ts
export type OrderAction = 'accept' | 'decline' | 'expire' | 'cancel' | 'pay' | 'expire_payment' | 'complete' | 'fail';

export async function changeOrderStatus(
  tx: Tx,
  deps: { outbox: OutboxService; boss: BossService },
  input: { orderId: string; from: OrderStatus; action: OrderAction; actorUserId: string | null; data?: Prisma.OrderUncheckedUpdateManyInput; reason?: string | null; now?: Date },
): Promise<void>;
```

| Action | From | To | Who may do it | Sets | Side effects (same transaction) |
|---|---|---|---|---|---|
| `accept` | `placed` | `accepted` | The vendor who owns the order, vendor role not suspended (`vendorProfile`, `src/applications/vendor-profile.ts:7-14`). Refused unless `accept_by > now`, the event is `announced` and visible, and the slot assignment is still `reserved` | `accepted_at`, `pay_by = now + ORDER_PAY_MINUTES` | Audit `order.accept`. Insert the order's `order_payments` row (`pending`, `amount = total`). No Maya call: the consumer's Pay makes the checkout (5.4, 03 §2.1). Email `order_accepted` to the consumer, with `pay_by` |
| `decline` | `placed` | `declined` | The vendor, same role check. Refused once `accept_by` has passed ("This order expired"), so expiries count as expiries for H3 | `declined_at`, `decline_reason`, `decline_note` | Audit `order.decline`, `reason` = the reason code (the note stays on the order). Email `order_declined` to the consumer |
| `expire` | `placed` | `expired` | The `expire-orders` job, when `accept_by <= now` | `expired_at` | No audit row. Email `order_expired` to the consumer and to the vendor |
| `cancel` | `placed`, `accepted` | `canceled` | 00 §4: the consumer who placed it; the vendor who owns it, with a reason (for example, accepted by mistake); staff, with a reason; the system, when the event is hidden or canceled or the vendor's role is suspended (below). Refused when the payment is `paid`: a paid order is never canceled | `canceled_at`, `canceled_by` (from the caller: the consumer route, the vendor route, the admin route, or `system` for a system cancel), `cancel_reason` (vendor, staff, system) | Audit `order.cancel`. A system cancel caused by a person (an admin hiding the event or suspending the vendor, the organizer canceling the event or removing the vendor) names that person as the actor; a job names none. A cancel of a `placed` order at or after `accept_by` is recorded as `expire` instead, so it counts as an expiry for H3. A cancel matches `placed` or `accepted`, whichever the order is in when it lands, so a cancel racing an accept still wins. A `pending` or `failed` payment goes `expire` (3.3). The consumer's and vendor's routes first end the checkout at Maya and refuse the cancel when Maya says it is paid or in progress (03 §2.5); system cancels don't call Maya: the job ends their checkouts within a minute (section 6), and a payment in that minute is a late payment. Email `order_canceled` to the other side: the vendor when the consumer cancels, the consumer when the vendor cancels, both when staff or the system cancel |
| `pay` | `accepted` | `paid` | Called by `applyMayaPayment` (3.3: the check, the job or the webhook) when the order is still `accepted` | `paid_at` | No audit row. B5: email `order_paid` to both sides. B6 adds: insert a `deliveries` row: `pending`, `provider = DELIVERY_PROVIDER`, `quote_amount = delivery_fee`, plus a `delivery_events` row (`kind = job`, to `pending`, note "Created on payment"). If the provider books by API (`test_courier`, the default since B8, or `grabexpress`), send a `book-delivery` job for it (`OutboxService.sendJob`, 03 §3.3); for `staff_maxim`, `hand_to_staff` at once (`pending` → `needs_staff`, 00 §4), which sends `staff_alert` (reason `to_book`) to staff (`STAFF_ALERT_EMAILS`). Email `order_paid` to the consumer (receipt) and to the vendor (prepare the order) |
| `expire_payment` | `accepted` | `payment_expired` | The `expire-orders` job, when `pay_by` plus the 2-minute grace (section 6) has passed, the payment isn't `paid`, and Maya isn't authenticating or processing one (00 §4, payment window: never release stock mid-payment) | `payment_expired_at` | No audit row. First the checkout is cancelled at Maya (`endCheckout`, 03 §2.5); then the `pending` or `failed` payment goes `expire`. Email `order_payment_expired` to the consumer and to the vendor |
| `complete` | `paid` | `completed` | Called by `changeDeliveryStatus` `deliver` | `completed_at` | Audit `order.complete` only when a staff member marked the delivery delivered. Email `order_completed` to the consumer and to the vendor |
| `fail` | `paid` | `failed` | Staff (admins), only when the order has no active or delivered delivery (00 §4: the delivery failed and staff close the order) | `failed_at`, `fail_reason` (required) | Audit `order.fail` with the reason. Email `order_failed` to the consumer and to the vendor. The payment stays `paid` until staff record a refund (3.3) |

Refusal messages (409): `accept`/`decline`: "This order was already answered" or "This order expired"; `cancel`: "This order can no longer be canceled"; `fail`: "Cancel or finish the delivery first"; others: "This order changed meanwhile. Refresh and try again." (the wording of `src/applications/payment-status.ts:20`).

**System cancels** (00 §4): the existing actions that hide an event (admin), cancel an event (organizer), suspend a vendor role (admin) and remove a vendor from an event (organizer, 04 §5 Q23) call `cancel` with `canceled_by` `system` and `actorUserId` set to that admin or organizer for each `placed` and `accepted` order they affect, in their own transaction, with `cancel_reason` "The event was hidden", "The event was canceled" or "The vendor is unavailable". Each writes an `order.cancel` audit row naming that person (`cancelOpenOrders`, `src/orders/order-status.ts`). `paid` orders are left for staff (02 P10).

### 3.3 Payment status changes (`applyMayaPayment`)

The one row per order is inserted as `pending` by `changeOrderStatus` `accept` (3.2); that insert is not a status change. Every change is an `updateMany` guarded on the expected status, in the caller's transaction, like 3.1. The Maya ones run through one function, `applyMayaPayment` (`src/order-payments/order-payment-status.ts`), whatever told us: the consumer's check, the job, or the webhook (03 §2.4.4).

| Action | From | To | Who | Sets | Side effects |
|---|---|---|---|---|---|
| `pay` | `pending`, `failed`, `expired` | `paid` | `applyMayaPayment` on `PAYMENT_SUCCESS` with the order's amount and currency (03 §2.4.4) | `paid_at`, `method` | If the order is `accepted`: `changeOrderStatus` `pay`. Otherwise (a late payment, 00 §4: paid after the order was canceled or expired): the order stays as it is, and `staff_alert` (reason `late_payment`) goes to staff, so they record a refund. `expired` and `failed` are allowed as a `from` so the money record stays true. An amount or currency that doesn't match changes nothing and sends one `staff_alert` (reason `payment_problem`) |
| `fail` | `pending` | `failed` | `applyMayaPayment` on a final failure of the current checkout (`PAYMENT_FAILED`, `AUTH_FAILED`, `PAYMENT_CANCELLED`, `PAYMENT_EXPIRED`, 03 §2.4.6) | `failed_at` | None. The order stays `accepted`; the consumer can try again until `pay_by` |
| `retry` | `failed` (or `pending` with a final or no checkout) | `pending` | The consumer's Pay (Try again), before `pay_by`, once Maya has said the old checkout is final (03 §2.3) | a new `provider_reference`; clears `provider_checkout_id`, `checkout_url`, `provider_status`, `failed_at` | Then the new checkout is created and stored |
| `expire` | `pending`, `failed` | `expired` | `changeOrderStatus` `cancel` and `expire_payment` | `expired_at` | Runs once the checkout is ended at Maya, or when there is none (03 §2.5). A checkout Maya says is paid goes `pay` instead |
| `refund` | `paid` | `refunded` | Staff, a record only (no money moves in test mode), after handling the refund outside the prototype (00 §4), when the order is `failed`, `canceled` or `payment_expired`. Built with the staff console (B6) | `refunded_at` | Audit `order_payment.refund` with the staff note |

Audit rows here only for `refund` (the only staff action). `entityType` `order_payment`.

### 3.4 `changeDeliveryStatus`

```ts
export type DeliveryAction = 'start_booking' | 'retry_booking' | 'book' | 'assign_rider' | 'pick_up' | 'deliver' | 'hand_to_staff' | 'cancel' | 'fail';

export async function changeDeliveryStatus(
  tx: Tx,
  deps: { outbox: OutboxService; boss: BossService },
  input: {
    deliveryId: string; from: DeliveryStatus; action: DeliveryAction;
    source: 'webhook' | 'job' | 'staff'; actorUserId: string | null;
    data?: Prisma.DeliveryUncheckedUpdateManyInput;
    note?: string | null; payload?: Prisma.InputJsonObject; providerEventId?: string | null; evidenceFileId?: string | null;
  },
): Promise<void>;
```

| Action | From | To | Who | Sets | Side effects |
|---|---|---|---|---|---|
| `start_booking` | `pending` | `booking` | The `book-delivery` job (`test_courier`, `grabexpress`) only. Staff claim the delivery instead (below) | `attempts + 1` | |
| `retry_booking` | `booking` | `pending` | The `book-delivery` job only, when the provider confirmed nothing was booked (03 §3.4) | `last_error` | The job throws so pg-boss retries |
| `book` | `booking`, `needs_staff` | `booked` | The job when the API returns a booking, or staff typing the Maxim reference | `booked_at`, `external_ref`, `fare_amount` (required from staff; from the API for GrabExpress), optional `tracking_url` | |
| `assign_rider` | `booking`, `booked`, `needs_staff` | `rider_assigned` | Webhook or refresh job, or staff | `rider_assigned_at`, `rider_name`, `rider_phone`, `vehicle_plate`, optional `tracking_url` | Email `delivery_rider_assigned` to the consumer |
| `pick_up` | `booked`, `rider_assigned`, `needs_staff` | `picked_up` | Webhook or job, or staff | `picked_up_at` | Email `delivery_picked_up` to the consumer |
| `deliver` | `rider_assigned`, `picked_up`, `needs_staff` | `delivered` | Webhook or job, or staff | `delivered_at`, optional `fare_amount` | `changeOrderStatus` `complete`, with the same actor |
| `hand_to_staff` | `pending`, `booking`, `booked`, `rider_assigned`, `picked_up` | `needs_staff` | `changeOrderStatus` `pay` for every `staff_maxim` delivery (00 §4: it waits here for a staff member to claim it and book it in Maxim); the job (booking interrupted or attempts used up, no update for too long, end of day); a webhook (the provider canceled, found no rider, failed or returned the delivery: 00 §4, a failure at any active step); or staff taking over | `last_error` when there is one | Email `staff_alert` to staff (`STAFF_ALERT_EMAILS`): reason `to_book` for a new `staff_maxim` delivery, else `needs_staff`. None when a staff member took it over themselves |
| `cancel` | `pending`, `booking`, `booked`, `rider_assigned`, `needs_staff` | `canceled` | Staff. Not after pickup (00 §4): the goods are with the rider, so that is `fail` | `canceled_at` | Before the change, cancel the booking at the provider when there is one (03 §3.6). The order stays `paid`: staff rebook with a new row (5.7) or close it as failed |
| `fail` | `booking`, `booked`, `rider_assigned`, `picked_up`, `needs_staff` | `failed` | Staff. A failure the provider reports goes to `needs_staff` first (`hand_to_staff`) | `failed_at`, `last_error` | The order stays `paid` until staff rebook or close it |

Every change, whatever its source, inserts a `delivery_events` row: `kind` from `source` (`staff` becomes `staff_action`), `from_status`, `to_status`, `actor_user_id`, `payload`, `provider_event_id`, `note`, `evidence_file_id`. Staff changes also write audit `delivery.<action>`, `entityType` `delivery`, with only the statuses in `changes` (section 9).

**Provider events can skip steps** (a webhook may say "picked up" before we saw "rider assigned"). The `from` lists above allow the forward skips. A provider event that would move the status backwards, or repeat the current one, changes nothing: the handler writes a `delivery_events` row with `to_status` null and a note "Ignored: already picked_up", and answers 200.

00-overview.md §4 allows the forward skips ("Courier updates may skip forward steps") and the exits from `needs_staff`. `retry_booking` goes beyond it (section 12).

**Claims** (00 §4: staff claim a delivery before booking it). The `claim` staff action (5.7) sets `claimed_by_user_id` and `claimed_at` with an `updateMany` that matches only an unclaimed row (or, with `takeOver`, a row claimed by someone else), and writes a `staff_note` row in `delivery_events`. It changes no status. Every other staff action on a claimed delivery is refused with 409 for anyone but the claimer.

### 3.5 Concurrency

- Two staff, or a webhook and a staff member, changing one delivery: the status-guarded `updateMany` lets one win; the other gets 409 (staff) or is logged as ignored (webhook).
- Accept and the expire job at the same moment: both are guarded on `placed`. `accept` also refuses once `accept_by` has passed, so a vendor can't win after the deadline.
- Extending the payment and the expire job can't overlap: the extension is refused once `pay_by` has passed (5.4), and the job waits 2 minutes past it.
- Placing orders: the per-consumer advisory lock of `src/orders/ordering.service.ts:118`, taken with `pg_try_advisory_xact_lock` (`hashtext('order:<userId>')`), keeps one consumer's requests one at a time for the hourly limit. A busy lock is a double tap and gets 409 "Your last order is still being placed" at once, never a wait that outlasts the transaction (15 s) on a slow database. `orders_one_placed_per_booth_key` refuses a second waiting order at the same booth (P2002 to 409).
- A duplicate webhook: `delivery_events_provider_event_key` (P2002: skip and answer 200), and the status guards (a second `pay` on a `paid` payment matches nothing: answer 200).

## 4. Slot price privacy (F1)

### 4.1 The rule

A viewer sees an event's slot prices when any of these hold:
1. `events.slot_price_visibility = 'all_vendors'` and the viewer gets the vendor view today (vendor role not suspended for the event page, `src/events/vendor-events.service.ts:131-134`; any vendor role with a profile for browse, vendor-events.service.ts:49).
2. The viewer is the event's organizer (`events.organizer_profile_id`'s `user_id`).
3. The viewer is an admin (`users.is_admin`).
4. The viewer's vendor profile has an application to this event with `status = 'approved'`. An assigned or reserved vendor counts (their application is `approved`). Declined, withdrawn and removed applications don't.

Everyone else, whatever roles they hold, gets **no price fields at all**: the API leaves the keys out of the response, and sends `pricesHidden: true` so the page shows "Price shared after approval". Hiding in the UI alone is not enough, because the JSON is readable.

The organizer's "Preview as vendor" (`?as=vendor`) shows what a vendor without an approved application sees (00 §4), so on an `approved_vendors` event it leaves the price fields out and sends `pricesHidden: true`, although rule 2 shows the organizer prices everywhere else. Admins, who always get the preview (vendor-events.service.ts:125-128), still see prices (rule 3).

What a viewer never sees changes nothing for these, which stay as they are:
- Public endpoints carry no price fields today (`src/public/public-pages.service.ts:258-282`).
- An assigned vendor's own amounts (`src/applications/vendor-applications.service.ts:202, 252, 346-347`): their application is approved.
- Organizer pages (`src/applications/organizer-vendors.service.ts:65-98`, `src/applications/organizer-all-applications.service.ts:116-166`, `src/events/organizer-events.service.ts:241-253`): the organizer only.
- The payment deadline and "paid to" in the summary (vendor-events.service.ts:186-187) are not prices and stay visible (proposed, 04 §5 Q8).

### 4.2 The helper

New file `src/events/slot-prices.ts`:

```ts
// Which of these events' slot prices the viewer may see (docs/event-shop/01 §4.1).
// One query for the approved applications, so Browse stays one round trip.
export async function eventsWithVisiblePrices(
  db: Tx | PrismaService,
  viewer: { id: string; isAdmin: boolean },
  events: { id: string; slotPriceVisibility: SlotPriceVisibility; organizerProfile: { userId: string } | null }[],
): Promise<Set<string>>;
```

It returns all ids for an admin; otherwise the `all_vendors` events, the viewer's own events, and the `approved_vendors` events where `application.findMany({ where: { eventId: { in }, status: 'approved', vendorProfile: { userId: viewer.id } } })` finds a row.

### 4.3 Every place that changes

**Schema and setting:**

| File:line | Change |
|---|---|
| `schema:441` | Add `slotPriceVisibility` (2.3) |
| `shared/events.ts:223` | Add `slotPriceVisibilitySchema = z.enum(['all_vendors', 'approved_vendors'])` next to `slotModeSchema` |
| `shared/events.ts:294-299` | `slotSettingsSchema` gets `priceVisibility: slotPriceVisibilitySchema` (required, so a stale client can't reset it) |
| `shared/events.ts:402-406` | `eventSetupSchema.slots` gets `priceVisibility: slotPriceVisibilitySchema` |
| `src/events/event-slots.service.ts:92-99` | `settings()` writes `slotPriceVisibility: input.priceVisibility` |
| `src/events/organizer-events.service.ts:241-245` | `setup()` returns `priceVisibility: event.slotPriceVisibility` |
| `src/events/organizer-events.service.ts:52-61` | No change: `create()` leaves the column to its database default (`approved_vendors`) |

`PUT /api/organizer/events/:id/slot-settings` (`src/events/organizer-events.controller.ts:149-155`) keeps its guard. Changing the setting needs no public page refresh: public pages show no prices.

**Vendor-facing responses:**

| File:line | Change |
|---|---|
| `shared/event-page.ts:24-42` | `vendorEventCardSchema`: `feeRange` becomes `z.string().nullable().optional()` (line 34), add `pricesHidden: z.boolean()` |
| `shared/event-page.ts:53-90` | `vendorEventSchema`: add `pricesHidden: z.boolean()`. `slotGroups[].feeRange` (line 76) and `summary.feeRange` (line 83) become `.optional()` |
| `shared/applications.ts:38-86` | `applyFormSchema`: add `pricesHidden: z.boolean()`. `slotGroups[].slots[].price` (line 80) becomes `z.number().nullable().optional()` |
| `shared/applications.ts:171-177` | `applicationSlotsSchema`: add `pricesHidden: z.boolean()`. It reuses `applyFormSchema.shape.slotGroups` (line 176), so the optional price carries over |
| `src/events/vendor-events.controller.ts:12-17` | Pass the whole `SessionUser` to `browse()` (it needs `isAdmin`) |
| `src/events/vendor-events.service.ts:47-101` | `browse()`: load `slotPriceVisibility` and the organizer's `userId` (already in `include`, line 26), call `eventsWithVisiblePrices` once, and spread `...(visible ? { feeRange } : {})` at line 91 plus `pricesHidden: !visible` |
| `src/events/vendor-events.service.ts:139-193` | `vendorView()` takes the viewer (`SessionUser`) instead of `viewerId`; both callers (lines 128 and 134) pass it. Leave out `feeRange` at line 177 and in `summary` at line 185 when hidden, and add `pricesHidden`. The organizer's preview counts as hidden on `approved_vendors` events (4.1) |
| `src/applications/vendor-applications.controller.ts:18-22, 65-69` | Pass the `SessionUser` to `form()` and `slots()` |
| `src/applications/vendor-applications.service.ts:54-99` | `form()`: compute visibility for the event, pass it to `slotGroups()` (line 97), add `pricesHidden` |
| `src/applications/vendor-applications.service.ts:422-437` | `slots()` (change of plans): same, for the application's event (line 435) |
| `src/applications/vendor-applications.service.ts:477-491` | `slotGroups(db, event, showPrices)`: `...(showPrices ? { price: ... } : {})` at line 487 |

Then `pnpm generate:api` rewrites `apps/api/openapi.json` and `shared/api/schema.ts` (docs/architecture.md:85).

**Picking a preferred slot** (changed 2026-12-02: a slot is picked with its price in view). On an `approved_vendors` event with `vendor_preference`, a vendor without an approved application picks no slot:
- The apply form shows no slot picker. It says "Pick your preferred slot after you're approved, when you can see prices."
- `POST /api/vendor/events/:slug/applications` and `PUT /api/vendor/applications/:id/preference` refuse a non-empty `preferredSlotIds` from a viewer who may not see the event's prices: 409 with that same line (`checkPreference` in `src/applications/vendor-applications.service.ts`). Sending an empty list still works, so a preference picked before the event was made private can be cleared.
- `GET /api/vendor/applications/:id` answers `pricesHidden`, so the application page lets the vendor pick only once they are approved.

Once approved, the vendor sees each slot's price on the application page (`GET /api/vendor/applications/:id/slots`, in both slot modes) and, where vendors choose, picks there. On `all_vendors` events the apply form keeps the picker, with the price on each tile. The `application_approved` email says the prices can be seen, and on `vendor_preference` events asks the vendor to pick or check a preferred slot (payload `slotChoice`).

**Web** (02 owns the screens): the pages that render `feeRange` and `price` show "Price shared after approval" when `pricesHidden` is true; the slot settings tab gets the "Who sees slot prices" choice.

## 5. Endpoints

### 5.0 Consumers and guards today

How a signed-in user with no `user_roles` row is treated today:

| Layer | Behaviour | Source |
|---|---|---|
| API | `AuthGuard` needs a session, an account not deleted, and the current terms and age confirmation. No role | `src/auth/auth.guard.ts:37-54`, `src/auth/legal.ts` |
| API | `PATCH /api/me` saves a phone number for a user with no role | `src/accounts/accounts.controller.ts:31-47`, `shared/accounts.ts:101-105` |
| Web, after login | `homePath` sends a role-less user to `/onboarding`, unless the login link carried `next` | `apps/web/src/lib/queries.ts:44-50`, `apps/web/src/components/auth/login-form.tsx:51` |
| Web, Google sign-in | Lands on `next`, or `/onboarding` | `login-form.tsx:68`, `sign-up-form.tsx:99` |
| Web, email signup | The verify-email page always goes on to `/onboarding`, dropping any `next` | `apps/web/src/components/auth/verify-email-result.tsx:22` |
| Web, onboarding | With no role, shows the role step, which requires at least one role | `apps/web/src/lib/onboarding.ts:14`, `shared/onboarding.ts:75-77` |
| Web, `/vendor`, `/organizer` | Redirect to `/onboarding?role=...` | `apps/web/src/components/layout/session-gate.tsx:15` |
| Web, account pages | `SignedInPage` has no area, so a role-less user stays | `signed-in-shell.tsx:81-93`, `apps/web/src/app/(account)/layout.tsx:4-5` |

So the API already lets a role-less user act, and nothing blocks them. The web app only steers them to onboarding, where they can't continue without picking a role (inferred: nothing on that screen lets them skip). For "consumer = user with no new role" to work, 02 must: put consumer pages (`/orders`, `/account/addresses`) under `SignedInPage` with no area; carry `next` through signup and email verification (verify-email-result.tsx:22) and Google; and send a role-less user without `next` somewhere other than the role step (proposed: the listing `/`). No API change is needed for this.

Every consumer endpoint below uses `AuthGuard` only, and checks ownership on each row. Rows that aren't the caller's answer 404, so ids can't be probed, as `GET /api/vendor/applications/:id` does (vendor-applications.service.ts:298).

Errors use the existing shape (`errorResponseSchema`, docs/architecture.md:87) and Nest exceptions: 400 validation, 401 signed out, 403 role missing or suspended or legal pending, 404 not found or not yours, 409 status or rule conflict, 429 rate limit, 503 a provider not configured or down.

### 5.1 Vendor products

Controller `src/products/vendor-products.controller.ts`, `@UseGuards(AuthGuard)` on the class like `src/applications/vendor-applications.controller.ts:10-11`. Every method starts with `vendorProfile(db, user.id)` (vendor-profile.ts:7-14), with `{ read: true }` on reads, so a suspended vendor can look but not change.

| Method | Path | Check | Request | Response | Main errors |
|---|---|---|---|---|---|
| GET | `/api/vendor/products` | Vendor role and profile (read) | | `vendorProductsSchema` | 403 |
| POST | `/api/vendor/products` | Vendor role not suspended | `productInputSchema` | `vendorProductSchema` (201) | 400 category not one of the vendor's active categories, photo not attachable, more than 4 photos, more than 100 products; 403 |
| PUT | `/api/vendor/products/:id` | Own, not deleted | `productInputSchema` | `vendorProductSchema` | 400, 403, 404 |
| PUT | `/api/vendor/products/:id/sold-out` | Own | `soldOutSchema` `{ soldOut: boolean }` | `soldOutResponseSchema` `{ product: vendorProductSchema, waitingOrderCount }` | 404 |
| PUT | `/api/vendor/products/sort` | Own | `productSortSchema` `{ productIds: uuid[] }` | `vendorProductsSchema` | 400 unless the ids are exactly the vendor's live products |
| DELETE | `/api/vendor/products/:id` | Own | | 204 | 404 |

`productInputSchema`: `name` (`text(80)`, `shared/events.ts:38`), `description` (`optionalLongText(500)`), `price` (positive, at most 2 decimals, at most 99,999.99), `categoryId`, `isActive` (default true), `photoFileIds` (0 to 4 unique uuids, in display order). `vendorProductSchema`: `id`, `name`, `description`, `price`, `currency`, `categoryId`, `categoryName`, `isActive`, `soldOut` (boolean, from `soldOutUntil > now`), `soldOutUntil`, `orderable` (boolean) with `notOrderableReason` (`'inactive' | 'sold_out' | 'category_excluded' | null`), `photos` (`{ id, url }[]`), `sortOrder`.

Sold out: `soldOut: true` sets `sold_out_until` to the next Manila midnight, `manilaInstant(<tomorrow>, '00:00')` (`shared/events.ts:23-25`); `false` sets null. `waitingOrderCount` is the number of the vendor's `placed` orders with an `order_items` row for this product, for the warning on the row (02 P2). It is one count on the `(vendor_profile_id, status, placed_at)` index, so it is cheap. Deleting sets `deleted_at` and retires its photos. Open orders keep working: items hold the name and price.

After each change commits: refresh `tags.vendor(vendorProfileId)` and `tags.event(id)` for each event where the vendor has a `reserved` assignment and the event is `announced` and hasn't ended (`src/public/tags.ts:5-21`, `src/public/public-refresh.service.ts:11-26`).

### 5.2 Public market page data

Added to `PublicController` (`src/public/public.controller.ts:10-37`), served by a new `src/public/public-market.service.ts`.

| Method | Path | Check | Request | Response | Main errors |
|---|---|---|---|---|---|
| GET | `/api/public/events/:slug/market` | None (public) | | `publicMarketResponseSchema` | 404 unless the event is an organizer event, `announced` or `completed`, and visible |
| POST | `/api/public/events/:slug/market/views` (B7) | None (public). At most 5 a second and 120 a minute from one client address | `marketViewSchema` `{ productId?: uuid }` | 204, and one more on today's count (2.14), up to the day's cap (below) | 400 a malformed id; 404 when the market page isn't shown (same rule as the GET), or the product isn't active, not deleted, and from a booth the page shows (a `reserved` slot there, a shop page, an account not deleted and a vendor role not suspended); 429 over the limit, and nothing counted |

`publicMarketResponseSchema` = `{ tags: string[], market }`, where `market` is:
- `eventId`, `slug`, `name`, `status`
- **Changed in B4 (00 §4: ordering status is always live):** the cached market response carries no `ordering` and no `takingOrders`. They come from `GET /api/events/:slug/ordering` below, which the market and booth pages read in the browser and again every minute, so a switch or a setting takes effect without a cache refresh. The rest of this bullet describes the fields as that endpoint answers them.
- `ordering` (now the live endpoint): `{ days: string[] (Manila dates), opensAt, closesAt, cutoffMinutes, acceptMinutes, payMinutes, enabled, deliveryFeeFrom, deliveryCities }`. `deliveryFeeFrom` is `DELIVERY_BASE_FEE` when `DELIVERY_PROVIDER` is `staff_maxim`, and null for `grabexpress` (the fee is the courier's quote). `deliveryCities` is `DELIVERY_AREA_CITIES`. The ordering banner shows both ("Delivery from ₱[base fee]"), and so does the basket bar until the consumer has an address (02 P3, P5). The exact fee for an address comes from the quote (5.4). Both come from config, which only changes on a restart, so caching them is safe. `enabled` is false for a `completed` event, when `events.ordering_enabled` is off, when the venue has no latitude and longitude (00 §4), or when a delivery fee key is unset or invalid (section 8), so the page hides ordering while the ordering endpoints answer 503. There is no "open now" flag: the response is cached, so the page works it out at request time with the shared `marketDayWindow` (5.8), and the API checks again on every order.
- `vendors[]`, in slot order like the accepted-vendor list (`src/public/public-pages.service.ts:284-307`): `vendorProfileId`, `shopName`, `slug`, `avatarUrl`, `slotLabel`, `categories` (`takingOrders` moved to the live endpoint below), and `products[]`: `id`, `name`, `description`, `price`, `currency`, `categoryName`, `photoUrls`, `soldOutUntil` (the page compares it with now, so the cache never freezes "sold out"), `orderableCategory` (false for excluded categories).

Only active, not deleted products. Vendors come from `reserved` assignments, like `eventInclude.assignments` (public-pages.service.ts:31-38), leaving out vendors whose role is suspended or whose account is deleted (02 P3: the booth leaves the online page). `vendorProfileId` is already public: vendor tags carry it (public-pages.service.ts:200).

**Caching.** `tags` = `tags.forEvent(event)` (`src/public/tags.ts:13-20`), which already lists the event, its organizer and each reserved vendor. The web app reads it with a new `getMarket(slug)` in `apps/web/src/lib/public-api.ts`, a copy of `getPublicEvent` (public-api.ts:22-32): `"use cache"`, `cacheLife("max")`, `cacheTag(...data.tags)`, and `cacheMissing()` on 404. It is refreshed by:
- product changes (5.1), through `vendor:<id>` and `event:<id>`;
- the changes that already refresh the event page: assignments reserved or ended, the event announced, canceled, hidden or completed (the completion job refreshes at `src/worker.ts:35-41`) (inferred from docs/architecture.md:204).

Signed-in parts (the basket, quotes, a consumer's orders) are never cached.

**View counts** (B7, H1): the limit uses the app's throttler (`@nestjs/throttler`, the named limits of `PLACE_SEARCH_LIMITS`, set again on the route, with no day limit) keyed on the client address from `X-Forwarded-For`, which `setupApp` narrows to the client behind public proxies (`TRUSTED_PROXY_HOPS`), as the sign-in limits do, and IPv6 addresses by /64. The limits are loose on purpose: a crowd on one venue Wi-Fi, or behind a mobile carrier's NAT, shares one address. **Shortcut:** a caller who skips the proxies and calls the API directly can choose its `X-Forwarded-For` and dodge the limit (the same as sign-ins). So each counter also stops at a daily cap (`VIEW_CAPS` in `public-market.service.ts`): 5,000 visits a day per market page and 1,000 opens a day per product. Over the cap the call still answers 204 and nothing is counted. The cap bounds what one caller can add, it doesn't stop them: a count sitting at its cap reads as suspect. A failed or refused count is dropped by the page: it never shows an error.

**Live ordering status** (B4, 00 §4): `GET /api/events/:slug/ordering`, public and never cached (`Cache-Control: no-store`), served by `src/orders/ordering.service.ts`. 404 unless the event is an organizer event, `announced` or `completed`, and visible. It answers `orderingStatusSchema`: `serverTime`, `enabled` (announced, visible, `ordering_enabled` on, a venue pin, the delivery fee config in place, and `DELIVERY_PROVIDER` `staff_maxim` until B6 wires GrabExpress quotes), `startsAt`, `endsAt`, `cutoffMinutes`, `acceptMinutes`, `deliveryFeeFrom`, `deliveryCities`, `eventName`, `venueName`, and `booths[]` (`vendorProfileId`, `slug`, `shopName`, `slotLabel`, `takingOrders`) for the reserved slots, leaving out a suspended vendor or a deleted account as the market page does (02 P3). Placing an order answers the same 404 as this endpoint for a hidden or unannounced event. The page works the window out with `marketDayWindow` (5.8) from `serverTime` plus the time counted since, and the API checks again on every order. `payMinutes` joins in B5.

**The organizer's switch** (`events.ordering_enabled`, 00 §4): `PUT /api/organizer/events/:id/ordering` with `eventOrderingSchema` `{ enabled: boolean }`, guarded like `PUT .../slot-settings` (4.3), answers the event setup and refreshes `tags.event(id)`.

### 5.3 Consumer addresses

Controller `src/accounts/addresses.controller.ts` in the accounts module, `@UseGuards(AuthGuard)`.

| Method | Path | Check | Request | Response | Main errors |
|---|---|---|---|---|---|
| GET | `/api/me/addresses` | Signed in | | `addressesSchema` | 401 |
| POST | `/api/me/addresses/locate` | Signed in | `pinSchema` `{ latitude, longitude }` | `addressLocationSchema` `{ barangay, barangayPsgcCode, city, plusCode }` | 400 coordinates out of range, or "We deliver in Davao City only for now" |
| POST | `/api/me/addresses` | Signed in | `addressInputSchema` | `addressSchema` (201) | 400; 409 at 10 addresses |
| PUT | `/api/me/addresses/:id` | Own | `addressInputSchema` | `addressSchema` | 400, 404 |
| POST | `/api/me/addresses/:id/default` | Own | | `addressesSchema` (200) | 404 |
| DELETE | `/api/me/addresses/:id` | Own | | 204 | 404 |

`addressInputSchema`: `label` (`optionalText(30)`), `recipientName` (`text(100)`), `phone` (`phoneSchema`), `addressLine` (`text(200)`), `landmark` (`text(120)`), `latitude`, `longitude` (numbers in range, stored to 6 decimals), `pinSource` (`gps`, `search`, `drag`), `gpsAccuracyM` (a number of 0 or more, only with `gps`, else 400), `pinConfirmed: z.literal(true)` (sets `pin_confirmed_at` to now), `googlePlaceId` (`optionalText(300)`), `notes` (`optionalLongText(300)`). There is no barangay or city in the input: on every save the API works them out from the pin, with the Plus Code, so a client can't send its own.

**Barangay lookup and Plus Code** (00 §4, Q16), in `src/accounts/address-location.ts`, used by `locate`, by every address save and by the venue pin (2.3):
- **Barangay:** a static GeoJSON of the official PSGC barangay boundaries for the cities in `DELIVERY_AREA_CITIES` (Davao City for now), committed as `apps/api/data/barangays.geojson` with each barangay's name, 10-digit PSGC code and city. It is loaded once at start and searched by point in polygon (ray casting over each barangay's rings, no new dependency). A pin inside no barangay is 400 "We deliver in Davao City only for now" (00 §4). Adding a city to `DELIVERY_AREA_CITIES` needs its boundaries in the file.
- **Plus Code:** `plusCode(latitude, longitude)` in `src/accounts/plus-code.ts`, the full 10-digit code, computed locally with no network call. It is our own small encoder following Google's reference `openlocationcode.js` (Apache-2.0), tested against Google's test vectors: Google doesn't publish its encoder to npm, and the `open-location-code` package there is an unmaintained third-party copy (B3a).
- `locate` answers the same values for a pin before it is saved, so the form shows the barangay as the pin moves (02 P4). It stores nothing.

The first address becomes the default. Making one the default clears the others in the same transaction (the partial unique index of 2.6 backs it). Deleting keeps the row and clears its personal fields (2.6). Deleting the default makes the newest remaining one the default. Every change locks the user's row, so the count, the one default and an edit racing a delete hold.

### 5.4 Consumer orders

Controller `src/orders/consumer-orders.controller.ts`, `@UseGuards(AuthGuard)`.

| Method | Path | Check | Request | Response | Main errors |
|---|---|---|---|---|---|
| POST | `/api/events/:slug/orders/quote` | Signed in, own address (below) | `orderQuoteRequestSchema` `{ vendorProfileId, addressId?, items?: { productId, quantity }[] }` | `orderQuoteSchema` `{ delivery?: deliveryQuoteSchema, items?, subtotal?, total? }` | 400 neither `addressId` nor `items`, items not all from `vendorProfileId`'s booth, quantity out of range; 404 event, booth or address; 409 ordering closed, the booth isn't taking orders, product not orderable; 503 quote failed, or "Ordering is temporarily unavailable" (section 8) |
| POST | `/api/events/:slug/orders` | Signed in, phone set, own address, not the booth's own vendor | `placeOrderSchema` `{ items: { productId, quantity, unitPrice }[], addressId, deliveryFee }` | `consumerOrderSchema` (201) | 403 "Add your mobile number first" or "You can't order from your own booth"; 409 ordering closed, not orderable, "A price changed" (with the new prices in `details`), "The delivery fee changed" (with the new quote in `details`), "Too far for delivery from this market", "You already have an order waiting at this booth" (P2002), "Your last order is still being placed" (the per-consumer lock is busy: a double tap, answered at once); 429 more than 10 orders in an hour; 503 "Ordering is temporarily unavailable" (section 8) |
| GET | `/api/orders` | Signed in | | `consumerOrdersSchema` (own, newest first) | 401 |
| GET | `/api/orders/:id` | Own | | `consumerOrderSchema` | 404 |
| POST | `/api/orders/:id/cancel` | Own | | `consumerOrderSchema` (200) | 404, 409 |
| POST | `/api/orders/:id/pay` | Own, order `accepted`, `pay_by > now` | | `payOrderResponseSchema` `{ checkoutUrl }` (200) | 404; 409 "Time to pay for this order has ended", "Your payment is being confirmed" (Maya is authenticating it), "Your payment went through", or a second tap while the first makes the checkout; 503 Maya unreachable or not set up |
| POST | `/api/orders/:id/extend-payment` | Own, order `accepted`, `pay_extended_at` null, `pay_by` at most 1 minute away and not passed | | `consumerOrderSchema` (200) | 404; 409 "You already added time to this order", "You can add time in the last minute only", or not accepted or time's up |
| POST | `/api/orders/:id/payment/check` | Own, order `accepted` with a `provider_checkout_id`; refused within 4 seconds of the last check (the page asks every 5) | | `consumerOrderSchema` (200) | 404; 429. Asks Maya for the current checkout (03 §2.4.6) and applies the answer (3.3). A Maya error is logged, and the order is answered as it is |

**Ordering unavailable** (00 §4, Delivery fee): when a delivery fee key is unset or invalid (section 8), the quote and place order answer 503 "Ordering is temporarily unavailable" before any other check, and the market page has `ordering.enabled: false` (5.2). Every other endpoint works as usual, including accepting, paying and delivering orders already placed, whose fees are locked.

**Place order, in one transaction:**
1. Advisory lock `order:<userId>` and the hourly count (3.5). 10 an hour is proposed.
2. Load the products; they must all belong to one vendor, who must have a `reserved` assignment at this event, `orders_enabled_at` set, a vendor role not suspended, and an account not deleted. The address must be the caller's, not deleted, and in `DELIVERY_AREA_CITIES`.
3. The ordering window (5.8) for that event and assignment.
4. Each product orderable (2.4), at the `unitPrice` the basket showed (409 "A price changed" with the new prices otherwise; the order uses the database price, never the request's); the excluded category ids come from `ORDER_EXCLUDED_CATEGORY_SLUGS`. If a configured slug matches no category, ordering refuses with 503 and logs an error, so a typo can never let food through (fail closed).
5. The delivery fee (5.8): `computeDeliveryFee` for `staff_maxim` (basis `formula`), or a fresh quote from the provider for `grabexpress` (basis `courier_quote`, 03 §7.2). A trip over `DELIVERY_MAX_KM` is refused with 409 "Too far for delivery from this market." If the fee differs from the `deliveryFee` the consumer saw, 409 with the new quote.
6. Money (5.8), `delivery_fee`, `delivery_distance_km` and `delivery_fee_basis`, snapshots (section 9), `courier_consent_at = now`, `accept_by = now + ORDER_ACCEPT_MINUTES`, insert the order and its items.
7. Email `order_placed` to the vendor and the consumer.

**Quote** (`POST /api/events/:slug/orders/quote`, the only quote endpoint): the delivery fee for one address at one booth, with or without items, before an order exists. The basket bar calls it for the default address, with or without the basket's items, and the checkout calls it with the items, again each time the consumer picks another address (02 P5). It runs the same guards as placing an order, steps 2 and 3: the vendor (`vendorProfileId`) has a `reserved` assignment at the event and takes orders, the address is the caller's, not deleted and in `DELIVERY_AREA_CITIES`, and the ordering window is open. With items, it also checks each one as step 4 does and answers `items`, `subtotal` and `total` at the database prices; without items, the answer has only `delivery`. Without `addressId` (a consumer with no address yet), it answers the items and `subtotal` with no `delivery` and `total` null, so the checkout shows the basket before the first address is added (02 P5). It skips the phone and hourly checks, because it orders nothing. `delivery` (`deliveryQuoteSchema`) is the fee as 5.8 works it out: `{ inRange: true, fee, distanceKm, basis }`, or `{ inRange: false, fee: null, distanceKm, basis }` over `DELIVERY_MAX_KM` or when the courier refuses the trip ("Distance SLA Exceeded", 03 §7.2). For `grabexpress` it asks the provider with no item lines (03 §7.2 sends zero package dimensions, so the items aren't expected to change the quote, inferred); placing the order asks again with the items.

**The basket reaches the checkout in its URL** (`?items=<productId>.<quantity>,...`, 02 §1.1, P5), so it survives log in, signup and an email link opened in another browser. The web checkout builds `orderQuoteRequestSchema` from it, and the quote checks every item as usual. No API change: the query string is untrusted input like any request body, and nothing is ordered without the quote and the place-order checks.

**No consent field.** Sharing an order's details with the courier, the rider and the vendor is needed to fulfil it, so the basis is the contract (Data Privacy Act §12(b), 00 §4). The checkout shows a privacy notice beside **Place order** instead of a check box (02 P5), and the API sets `orders.courier_consent_at = now` at placement to record that it was shown. The consumer's account phone (`users.phone`) is required; the address has the recipient's phone.

**Pay:** `accept` inserts the order's one `order_payments` row (`pending`, `amount = total`, 3.2). `POST /api/orders/:id/pay` makes the Maya checkout on the first tap and stores it (03 §2.2). On a later tap it first asks Maya about the current checkout: still open, the same `checkout_url`; final (failed or cancelled), a new checkout with a new reference (Try again, 3.3 `retry`); paid or in progress, 409. There is no `create-checkout` job: the vendor's accept never calls Maya, and if Maya is down the consumer taps again (03 §2.1).

**Cancel** (`POST /api/orders/:id/cancel`, and the vendor's, 5.5): for an `accepted` order, the checkout is ended at Maya before the cancel's transaction (03 §2.5). Refused with 409 when Maya says the payment went through ("Your payment went through, so this order can't be canceled here. Email us at …", and the order is then `paid`) or is in progress; 503 when Maya can't be reached.

**Pay extension** (00 §4, payment window): `POST /api/orders/:id/extend-payment` is one `updateMany` that matches only the caller's `accepted` order with `pay_extended_at` null and `now < pay_by <= now + 1 minute`. It sets `pay_by = pay_by + ORDER_PAY_EXTENSION_MINUTES` and `pay_extended_at = now`. When nothing matched, the order is read again to pick the 409 message. It is not a status change, so no audit row and no email: `pay_extended_at` is the record, and the vendor's card shows the new `payBy` on its next refresh (02 P6). Maya needs no call: a checkout lives an hour from its creation, which is after acceptance, and `ORDER_PAY_MINUTES` plus the extension is at most 60 (section 8).

`consumerOrderSchema`: `id`, `number` (formatted `ORD-0001`), `status`, `event` (`slug`, `name`), `shop` (`shopName`, `slug`, `slotLabel`), `items` (`name`, `unitPrice`, `quantity`, `lineTotal`), `subtotal`, `deliveryFee`, `total`, `currency`, `dropoff` (the snapshot, the consumer's own), `declineReason`, `declineNote`, `cancelReason`, `canceledBy`, `placedAt`, `acceptBy`, `payBy`, `payExtendedAt`, `payExtensionMinutes` (`ORDER_PAY_EXTENSION_MINUTES`, for "Need 5 more minutes?", 02 P7), `serverTime` (so countdowns survive a phone with the wrong clock: time left is the deadline minus `serverTime` plus the time counted on the phone since the response, 02 §3.6), `canCancel`, `canPay` (accepted, before `pay_by`, payment `pending` or `failed`, and not in progress), `payment` (`status`, `inProgress` (Maya is authenticating or processing it), `amount`, `method`, `paidAt`) or null, `paidAt`, `delivery` (`status`, `riderName`, `riderPhone`, `vehiclePlate`, `trackingUrl`, `pickedUpAt`, `deliveredAt`) or null. Never the vendor's phone or name, or the commission. The order page polls `GET /api/orders/:id` every 10 seconds while the order isn't ended (02).

**As built:** B4 shipped `consumerOrderSchema` without the pay fields, and B5 added them (`payBy`, `payExtendedAt`, `paidAt`, `payExtensionMinutes`, `canPay`, `payment`). Its items also carry `productId`. B6 added `failReason` and `delivery` (`status`, `riderName`, `riderPhone`, `vehiclePlate`, `riderAssignedAt`, `pickedUpAt`, `deliveredAt`): no `trackingUrl`, since Maxim has none and GrabExpress waits for its phase. `delivery.status` is the raw status; the page never shows `needs_staff`, and treats `needs_staff` with a `riderAssignedAt` as "Delivery problem" (a rider sent back to booking, 02 P8). The rider's name, phone and plate are sent only while the rider is on the job (`rider_assigned`, `picked_up`), as the pages show them.

### 5.5 Vendor order inbox and decisions

Controller `src/orders/vendor-orders.controller.ts`, `@UseGuards(AuthGuard)`, `vendorProfile()` in each method.

| Method | Path | Check | Request | Response | Main errors |
|---|---|---|---|---|---|
| GET | `/api/vendor/orders` | Vendor role and profile (read) | `vendorOrdersQuerySchema` `{ view: 'open' \| 'done', eventId? }` | `vendorOrdersSchema` `{ serverTime, payMinutes, openCount, orderingNow, orders }` | 403 |
| GET | `/api/vendor/orders/:id` | Own (`vendor_profile_id`) | | `vendorOrderSchema` | 404 |
| POST | `/api/vendor/orders/:id/accept` | Own, role not suspended | | `vendorOrderSchema` (200) | 403, 404, 409 (3.2) |
| POST | `/api/vendor/orders/:id/decline` | Own, role not suspended | `declineOrderSchema` `{ reason, note }` | `vendorOrderSchema` (200) | 400 `other` without a note; 403, 404, 409 |
| POST | `/api/vendor/orders/:id/cancel` | Own, role not suspended, order `placed` or `accepted` | `cancelOrderSchema` `{ reason }` | `vendorOrderSchema` (200) | 400 no reason; 403, 404, 409 (3.2) |
| PUT | `/api/vendor/ordering` | Vendor role not suspended | `vendorOrderingSchema` `{ enabled: boolean, acceptTerms?: true }`: turning on needs `acceptTerms: true` | `{ ordersEnabledAt }` (200) | 400 Vendor Terms not accepted; 403 |

`PUT /api/vendor/ordering` sets `vendor_profiles.orders_enabled_at` to now (on) or null (off), 00 §4. Turning on is acceptance of the Vendor Terms (a check box for the terms, 02 P2), whose draft line is "When a buyer orders from your booth, we share your name, mobile number and booth location with the courier and its rider so they can collect the order." (pending the lawyer). After it commits, refresh the same tags as a product change (5.1).

`open` is `placed`, `accepted` and `paid`; `done` is the rest. The inbox is polled every 5 seconds while it is open (00 §4, 02 P6). The query reads the `(vendor_profile_id, status, placed_at)` index and returns every `placed` order (one per consumer and booth at most) plus at most 50 `accepted` and `paid` ones by `accept_by`, so polling stays cheap and a waiting order is never left out.

`orderingNow` (new): `{ eventId, eventName, closesAt }[]`, the vendor's markets whose ordering window (5.8) is open now, from the vendor's `reserved` assignments. It is empty outside market hours. The inbox's empty state uses it ("Ordering is open at Lanang Holiday Flea until 10 PM."). Every other `/vendor` page fetches `view=open` once on load and keeps polling it every 5 seconds while the page is visible and `orderingNow` is not empty or `openCount` is above 0, so a new order opens the full-screen alert on any vendor page (02 P6, 03 §8.1). Otherwise those pages only refetch on focus, as today.

`payMinutes` (new) is `ORDER_PAY_MINUTES`. The full-screen "Order accepted" confirmation uses it to show "Set the items aside until [time]" before the server has set `pay_by` (02 P6): the time is `serverTime` now plus the 10 seconds plus `payMinutes`. Once the accept is sent, the card shows the server's `payBy`.

**Accept is held in the browser for 10 seconds** (02 P6, the full-screen confirmation with its Undo). No API change and no new status: the web app waits 10 seconds after the tap before it calls `POST .../accept`, and **Undo** simply doesn't call it. So 00 §4's status machine stays as it is, and the `order_accepted` email, sent in `accept`'s transaction (3.2), naturally waits for the undo window. The app sends the accept at once, without waiting, when the page is about to be hidden (`visibilitychange` to hidden, or `pagehide`) or when `accept_by` is less than 15 seconds away by `serverTime`, so a held accept is never lost to a locked phone or a deadline. The 10 seconds come out of the consumer's wait, not out of `pay_by`, which starts when the server accepts.

`vendorOrderSchema`: `id`, `number`, `status`, `event` (`slug`, `name`), `slotLabel`, `items`, `subtotal`, `commissionAmount`, `vendorAmount` (subtotal minus commission, "what you would receive"), `currency`, `recipientFirstName` (the first word of the dropoff `recipientName`), `recipientPhone` (the dropoff `phone`, so the vendor can reach the consumer about a problem with the order), `dropoffBarangay`, `dropoffCity` (02 P6), `placedAt`, `acceptBy`, `payBy`, `payExtendedAt`, `serverTime`, `declineReason`, `declineNote`, `cancelReason`, `canceledBy`, `delivery` (`status`, `riderName`, `riderPhone`, `vehiclePlate`) or null. Never the consumer's full address (Glenn, 2026-11-29, 04 §5 Q11). After retention the snapshot fields are null (9.3).

**As built in B4:** `vendorOrdersQuerySchema` has no `eventId` filter (the inbox is one list across the vendor's markets), B5 added `payMinutes` to `vendorOrdersSchema` and `payBy`, `payExtendedAt` and `paidAt` to `vendorOrderSchema`; B6 adds `delivery`, with `riderAssignedAt` and the same rider rules as the consumer's. `vendorOrderSchema` also has `history` (`{ status, at }[]`, from the status times) and `productId` on its items.

`declineOrderSchema`: `reason` (`orderDeclineReasonSchema`), `note` (`optionalLongText(300)`), refined so `other` needs a note. Labels in `orderDeclineReasonLabels` (Out of stock, Just sold at the booth, Closing soon, Can't hand it over now, Other, as 02 §4.3). `cancelOrderSchema`: `reason` (`text(300)`), required.

### 5.6 Webhooks

Controller `src/order-payments/maya-webhook.controller.ts` and `src/deliveries/delivery-webhook.controller.ts`. No auth guard: the provider's signature is the check (03 says exactly how). Maya signs the parsed JSON, so its webhook needs no raw body; GrabExpress's check is a header value. (`rawBody` was needed only for PayMongo's HMAC.)

| Method | Path | Check | Request | Response | Main errors |
|---|---|---|---|---|---|
| POST | `/api/webhooks/maya` | Maya's RSA-SHA256 signature v1 against the two sandbox signing keys, and a timestamp within 5 minutes. The body only names the payment: for one of ours, the API reads it from Maya and applies that, once per `<id>:<status read>` (`payment_webhook_events`, 2.9); another key holder's checkout is not read or stored (03 §2.4.4) | Maya's PaymentResponse (03 §2.4.3) | 200 `{ received: true }`, also for duplicates and other key holders' checkouts | 401 bad or missing signature or timestamp; 400 no `id` and `status`; 503 Maya can't be read (Maya retries) |
| POST | `/api/webhooks/grabexpress` | GrabExpress auth (03) | GrabExpress event (03) | 204, also for duplicates and ignored statuses (03 §7.5) | 401 bad auth |

`staff_maxim` has no webhook (staff update it). `maxim_business` has none until it is built.

Handlers do their work in one transaction and answer 200 (Maya) or 204 (GrabExpress); a 5xx makes the provider retry, which the status guards, `payment_webhook_events` and `delivery_events_provider_event_key` make safe.

### 5.7 Staff: orders and deliveries

Controllers `src/orders/admin-orders.controller.ts` and `src/deliveries/admin-deliveries.controller.ts`, both `@Controller('admin')` `@UseGuards(AdminGuard)` like `src/admin/admin.controller.ts:26-27` (`src/auth/admin.guard.ts:8-17`). Admin changes go only through admin endpoints (docs/architecture.md:139). POST actions answer 200 with `@HttpCode(200)` like admin.controller.ts:54.

| Method | Path | Request | Response | Main errors |
|---|---|---|---|---|
| GET | `/api/admin/orders` | `adminOrdersQuerySchema` `{ status?, eventId?, q? (ORD number or shop), needsRefund? }` | `adminOrdersSchema` | 403 |
| GET | `/api/admin/orders/:id` | | `adminOrderSchema` (everything: snapshots, items, payments, deliveries with their events) | 404 |
| POST | `/api/admin/orders/:id/cancel` | `cancelOrderSchema` `{ reason }` | `adminOrderSchema` | 409 (3.2) |
| POST | `/api/admin/orders/:id/fail` | `failOrderSchema` `{ reason }` | `adminOrderSchema` | 409 (3.2) |
| POST | `/api/admin/orders/:id/deliveries` | `rebookDeliverySchema` `{ provider: 'staff_maxim' \| 'grabexpress' }` | `adminOrderSchema` (201) | 409 order not `paid`, or a delivery is still active (P2002 on 2.10's index) |
| POST | `/api/admin/order-payments/:id/refund` | `refundPaymentSchema` `{ note }` | `adminOrderSchema` | 409 (3.3) |
| GET | `/api/admin/deliveries` | `adminDeliveriesQuerySchema` `{ view: 'needs_staff' \| 'active' \| 'ended' }` | `adminDeliveriesSchema` `{ serverTime, deliveries }` (`serverTime` for "Paid 2 min ago", 02 §3.6) | 403 |
| GET | `/api/admin/deliveries/:id` | | `adminDeliverySchema` (pickup and dropoff ready to copy, the log, evidence links `/api/files/<id>`) | 404 |
| POST | `/api/admin/deliveries/:id/actions` | `deliveryStaffActionSchema` | `adminDeliverySchema` | 400; 409 stale status |
| POST | `/api/admin/deliveries/:id/notes` | `deliveryNoteSchema` `{ note, evidenceFileId? }` | `adminDeliverySchema` (201) | 400 file not attachable |

**As built in B8 (automatic booking with the test courier, Glenn 2026-12-01, 03 §3.8):**
- `changeDeliveryStatus` gains `start_booking`, `retry_booking` and `cancel` (from `needs_staff` only in use), `book` from `booking`, and `hand_to_staff` from every active step (3.4). Staff still send a delivery back only from `booked` or `rider_assigned`: the service refuses `take_over` from `picked_up`. The system's `hand_to_staff` alert is reason `to_book` for a new `staff_maxim` delivery and `needs_staff` for anything else, with the courier's error.
- A courier's update that skips steps is walked one step at a time in one transaction (`moveForward`, `src/deliveries/delivery-jobs.ts`), so every step keeps its time, its log row and its emails, and the staff `from` lists of B6 stay as they are.
- A new action on the existing route, `rebook` `{ from }` (labelled **Book it by hand instead**), stands in for `POST /api/admin/orders/:id/deliveries` while the all-orders pages aren't built. Only for an automated provider's delivery in `needs_staff`: when it has an `external_ref`, the provider's `cancel` first (a refusal or no answer is 409 "The courier refused to cancel: <reason>"); then one transaction ends it `canceled` (`canceled_at`), creates a `staff_maxim` row (`quote_amount` copied) and moves it `pending` → `needs_staff` with the staff member as actor (no alert: they are on it). It answers 200 with the new delivery. On a `staff_maxim` delivery: 409 "This delivery is already booked by hand". After pickup (`picked_up_at` set): 409 "The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive." (00 §4: canceled only before pickup).
- Staff steps on an automated delivery are refused with 409 "The courier is handling this delivery", except Close as failed (`fail`) from `needs_staff`. The courier moves it until it needs a person.
- The registry (03 §3.1) is a Nest provider, `DELIVERY_PROVIDERS` (`configuredProviders()`), that tests replace through `createTestApp`. The worker builds the same registry.

**As built in B6 (core only, Glenn 2026-11-30: "focus on the core features nice to haves can wait"):**
- Routes: `GET /api/admin/deliveries` (views `needs_staff` and `active`, with `counts`), `GET /api/admin/deliveries/:id`, and `POST /api/admin/deliveries/:id/actions`. Every action carries `from`, the status the page showed, and a delivery that changed since is refused with 409 "This delivery changed. Reload to see the latest.".
- Actions: `book` `{ externalRef (1 to 60), fareAmount (₱0.01 to ₱99,999.99, 2 decimals) }`, `assign_rider` `{ riderName, riderPhone (phoneSchema), vehiclePlate? }`, `pick_up`, `deliver`, `take_over` `{ note }` (labelled Send back to booking: from `booked` or `rider_assigned` only, sets `last_error`) and `fail` `{ note }`, which ends the delivery and then the order as `failed` in one transaction, so one tap is 02 P9's Close as failed. `book` clears the rider fields and `last_error`. The `from` lists are 03 §4.4's staff steps; 3.4's forward skips for webhooks come with GrabExpress.
- Not built yet: `claim` (and its columns), `edit`, `cancel`, the notes endpoint and evidence files, rebook (`POST /api/admin/orders/:id/deliveries`), the all-orders routes, `fail` and `cancel` on `/api/admin/orders`, and the refund record. The 03 §4.5 rule that one named staff member books from the only Maxim account, plus the status guard, stands in for claims meanwhile.
- `deliveries` has no `tracking_url`, `attempts`, `claimed_by_user_id`, `claimed_at` or `canceled_at`, and `delivery_events` no `provider_event_id` or `evidence_file_id` yet: the phases that use them add them. `delivery_events.created_at` defaults to `clock_timestamp()`, so the two rows one payment writes keep their order.
- Delivery emails carry no phone number (section 9): the rider emails name the rider and plate, and the order page has Call rider.

`needs_staff` view: `needs_staff` deliveries, with their claim. Every `staff_maxim` delivery waits there until it is booked (00 §4), so it is also the staff booking queue. A courier's delivery shows there only once it needs a person; while the courier has it, it is in the `active` view (In progress). The console polls it every 5 seconds (02 P9).

`needsRefund`: orders with a `paid` payment whose order is `failed`, `canceled` or `payment_expired`.

`deliveryStaffActionSchema`, a discriminated union on `action`, each with optional `note` and `evidenceFileId`:
- `claim` `{ takeOver? }` (no status change, 3.4: "Take this delivery" and "Take over" in 02 P9)
- `book` `{ externalRef, fareAmount, trackingUrl? }`
- `assign_rider` `{ riderName, riderPhone, vehiclePlate, trackingUrl? }`
- `pick_up`
- `deliver` `{ fareAmount? }`
- `edit` `{ externalRef?, fareAmount?, riderName?, riderPhone?, vehiclePlate?, trackingUrl? }` (no status change: corrects mistyped booking and rider fields until the delivery is delivered, 02 P9; logged as a `staff_action` row)
- `take_over` (maps to `hand_to_staff`) `{ note }`
- `cancel` `{ note }`
- `fail` `{ note }`

Every action but `claim` needs the caller to hold the claim when the delivery is claimed (3.4). `evidenceFileId` is checked with `assertAttachable(tx, id, admin.id, 'delivery_evidence')` (files.service.ts:334-351).

Rebook (00 §4: the old row has already ended as `failed` or `canceled`): inserts a new `pending` delivery with the chosen provider (not `maxim_business`), then the same `book-delivery` job, or for `staff_maxim` the same move to `needs_staff`, as `pay` (3.2).

### 5.8 Rules shared by the order endpoints

**Ordering window** (00-overview.md §4). Two parts:
- `marketDayWindow(schedule, now, cutoffMinutes)` in `shared/orders.ts`, pure, used by the web page and the API. With `day = manilaParts(now).date` (`shared/events.ts:28-31`): open when `day` is between the Manila dates of `starts_at` and `ends_at`, and `now` is at or after `manilaInstant(day, opensAt)` and before `manilaInstant(day, closesAt) - cutoffMinutes`. Returns `{ open: true, closesAt }` or `{ open: false, reason: 'not_a_market_day' | 'before_opening' | 'after_cutoff' }`. The event's hours are the same every day (schema:401-404).
- `orderingWindow(event, assignment, vendorRole, now)` in `src/orders/ordering-window.ts` adds: event `announced`, `moderation_state = 'visible'`, `host_vendor_profile_id` null (pop-ups take no orders, 00 §3), `ordering_enabled` on and the venue's `latitude` and `longitude` set (00 §4), assignment `reserved`, vendor `orders_enabled_at` set, vendor role not suspended and account not deleted. Reasons `not_announced`, `popup`, `ordering_off` (the organizer's switch, or no venue pin), `vendor_unavailable`.

Only placing an order checks the window (00 §4). Accepting checks that the event is still `announced` and visible and the assignment `reserved` (3.2), so an order placed just before the cutoff can still be accepted. Paying checks only `pay_by`.

**Money** (00-overview.md §4), in `src/orders/order-money.ts` with `Prisma.Decimal` (never floats): `line_total = unit_price * quantity`; `subtotal = sum(line_total)`; `commission_amount = (subtotal * commission_rate).toDecimalPlaces(2, ROUND_HALF_UP)`; `total = subtotal + delivery_fee`. Prices always come from the database, never the request.

**Delivery fee** (00 §4, Delivery fee), in `src/orders/delivery-fee.ts`, next to `order-money.ts`. One pure function, so the quote, placing an order and the seed all get the same answer:

```ts
// The distance-based delivery fee (docs/event-shop/00-overview.md §4, Delivery fee).
// Pure: the caller passes both pins and the DELIVERY_* values (section 8).
export function computeDeliveryFee(
  venue: { latitude: number; longitude: number },
  dropoff: { latitude: number; longitude: number },
  config: DeliveryFeeConfig,
): { inRange: true; distanceKm: Prisma.Decimal; fee: Prisma.Decimal } | { inRange: false; distanceKm: Prisma.Decimal };
```

- **Distance:** the haversine distance from the venue's pin (`events.latitude`, `longitude`) to the drop-off pin, on a sphere of radius 6,371 km, times `DELIVERY_ROAD_FACTOR`, rounded half up to 2 decimals (`numeric(6,2)`). The fee is worked out from that rounded distance, so a stored `delivery_distance_km` always gives back its stored `formula` fee. Only the haversine uses floats; the fee uses `Prisma.Decimal`, like the money.
- **Too far:** a distance over `DELIVERY_MAX_KM` is `inRange: false`. Exactly `DELIVERY_MAX_KM` is in range.
- **Fee:** `DELIVERY_BASE_FEE + DELIVERY_PER_KM * max(0, distanceKm - DELIVERY_BASE_KM)`, at least `DELIVERY_MIN_FEE`, then rounded **up** to the next multiple of `DELIVERY_ROUND_TO` (with 5: ₱61 becomes ₱65, and ₱65 stays ₱65).
- **By provider:** `staff_maxim` has no price API, so it charges this fee, basis `formula`. For `grabexpress`, the fee is the provider's quote for the pickup and dropoff (03 §7.2), basis `courier_quote`, shown and locked on the order at placement, because how long a GrabExpress quote holds is not documented (03 §7.2). Its distance is still worked out and checked against `DELIVERY_MAX_KM` the same way, so `delivery_distance_km` means the same for both providers (proposed). Troika absorbs any difference from the fare.

### 5.9 Shared schema files

New files in `packages/shared/src/`, each exported from `shared/index.ts`:

| File | Schemas and helpers |
|---|---|
| `products.ts` | `productInputSchema`, `vendorProductSchema`, `vendorProductsSchema`, `soldOutSchema`, `soldOutResponseSchema`, `productSortSchema`, `vendorOrderingSchema`, `MAX_PRODUCT_PHOTOS` (4), `MAX_PRODUCTS` (100) |
| `market.ts` | `marketProductSchema`, `marketVendorSchema`, `publicMarketSchema`, `publicMarketResponseSchema`, `eventOrderingSchema` |
| `addresses.ts` | `pinSchema`, `addressLocationSchema`, `addressPinSourceSchema`, `addressInputSchema`, `addressSchema`, `addressesSchema`, `addressFieldsSchema` (the form's typed fields), `venuePinSchema`, `barangayLabel()`, `MAX_ADDRESSES` (10). `googleMapsUrl()` is added in B6, with the staff console that uses it |
| `orders.ts` | `orderStatusSchema`, `orderCanceledBySchema`, `orderDeclineReasonSchema`, `orderDeclineReasonLabels`, `orderPaymentStatusSchema`, `deliveryFeeBasisSchema`, `orderNumber()`, `marketDayWindow()`, `orderItemsInputSchema`, `deliveryQuoteSchema` (the `delivery` part of `orderQuoteSchema`), `orderQuoteRequestSchema`, `orderQuoteSchema`, `placeOrderSchema`, `consumerOrderSchema`, `consumerOrdersSchema`, `payOrderResponseSchema`, `vendorOrdersQuerySchema`, `vendorOrderSchema`, `vendorOrdersSchema`, `declineOrderSchema`, `cancelOrderSchema`, `adminOrdersQuerySchema`, `adminOrderSchema`, `adminOrdersSchema`, `failOrderSchema`, `refundPaymentSchema` |
| `deliveries.ts` | `deliveryProviderSchema`, `deliveryStatusSchema`, `adminDeliveriesQuerySchema`, `adminDeliverySchema`, `adminDeliveriesSchema`, `deliveryStaffActionSchema`, `deliveryNoteSchema`, `rebookDeliverySchema` |
| `counts.ts` (B7) | `marketViewSchema`, `adminCountsQuerySchema`, `adminCountsSchema` |

New API modules, registered in `src/app.module.ts`: `ProductsModule` (`src/products/`), `OrdersModule` (`src/orders/`), `DeliveriesModule` (`src/deliveries/`), following "one module per area" (docs/architecture.md:73-75). The addresses controller joins `AccountsModule`; the market service joins `PublicModule`.

### 5.10 Admin counts (B7)

`GET /api/admin/counts` on `AdminController` (`AdminGuard`: 401 signed out, 403 for anyone but an admin), served by `src/admin/admin-counts.service.ts`. Request `adminCountsQuerySchema` `{ eventId?: uuid }` (400 otherwise). Response `adminCountsSchema` (`shared/counts.ts`). An `eventId` narrows everything to that event's orders, deliveries and views, except H5, which is a share of events. Read once when the page opens, never polled.

Shares are numbers from 0 to 1, and **null when the denominator is 0**, so nothing divides by zero. Medians are null with nothing to take the median of. Money averages are rounded to the centavo.

| Part | Field | Exact meaning |
|---|---|---|
| Filter | `events` | Events with any order or view count, the latest `starts_at` first, then by name |
| H1 | `views[]` | Per event with counts: `marketVisits` = the sum of `count` where `product_id` is null, `productViews` = the sum where it is set, over every day. Most visits first |
| H2 | `vendorOrders[]` | Per event and shop with at least one order (a shop with none isn't listed): `orders` = every order placed, in any status; `paidOrders` = orders with `paid_at` set (`paid`, `completed`, `failed`); `averageOrderValue` = the average `subtotal` of the paid orders (goods only, without the delivery fee), null with none |
| H3 | `answers` | Over orders with `accepted_at`, `declined_at` or `expired_at` set: `acceptanceRate` = accepted over the three, `expiredShare` = expired over the three. A cancel of a `placed` order after `accept_by` is recorded as an expiry (3.2), so it counts here. Orders still `placed`, and orders the consumer canceled before an answer, don't count. `medianAnswerSeconds` = the median of `coalesce(accepted_at, declined_at) - placed_at` over the answered ones (expiries have no answer) |
| H4 | `delivery` | Over `deliveries` rows. `booked` = rows with `booked_at` set. `bookedWithoutStaff` = those whose provider isn't `staff_maxim` and whose log has no move to `needs_staff`. Since B8, `test_courier` bookings count here, so the share measures the automatic pipeline, not a real courier (03 §3.8). `medianPaidToRiderSeconds` = the median of `rider_assigned_at - orders.paid_at` over rows with a rider (after Send back to booking, the latest assignment). `failedShare` = `failed` over rows that ended `delivered` or `failed` |
| H5 | `slotPrices` | Organizer events (`organizer_profile_id` set; pop-ups have no slots) past `draft`: `share` = those with `slot_price_visibility = 'approved_vendors'` over all of them |
| Fee against fare | `fees` | `delivered` rows with both `quote_amount` (the fee charged, `orders.delivery_fee`) and `fare_amount` (what Troika paid): `deliveries[]` = the latest 100 by `delivered_at`, with `orders.delivery_distance_km`; `bands[]` = count and average fee, fare and fare minus fee, by road distance: up to 2 km, over 2 to 5, over 5 to 8, over 8 to 12, and over 12 (the calibration points of 00 §4, Delivery fee); `total` = the same over all of them. A positive difference is what Troika absorbed |

## 6. Jobs and worker

Queues are named in `src/notifications/boss.service.ts:4-12`, created in `start()` (boss.service.ts:33-41), and worked and scheduled in `src/worker.ts:30-66`. Each scheduled handler works one row per transaction and moves on after an error, like `src/jobs/cleanup.ts` (each file in its own transaction) and `src/jobs/retention.ts:29-31` (each event in its own). The worker gets `OutboxService` and `BossService` from its module, which already imports `NotificationsModule` (worker.ts:17-18).

| Queue (new) | When | Created with | What it does | Idempotency |
|---|---|---|---|---|
| `expire-orders` | `boss.schedule(EXPIRE_ORDERS_QUEUE, '* * * * *')`, every minute | default options | `placed` orders with `accept_by <= now`: `changeOrderStatus` `expire`. Then `runPaymentJobs` (`src/order-payments/checkout.ts`, B5): first it asks Maya about `pending` payments of `accepted` orders with a checkout not checked for a minute (at most 50, oldest first) and applies the answers (3.3), which catches a consumer who paid and never came back; then `accepted` orders with `pay_by <= now - 2 minutes`: end the checkout at Maya first (`endCheckout`, 03 §2.5; 00 §4), then `expire_payment`. It also cancels, within a minute, the checkout of a payment left `expired` with a checkout Maya hasn't ended (a system cancel, which calls no provider, or a Pay that raced a cancel), and applies the payment when Maya refuses (a late payment, 3.3). It never expires an order whose payment Maya is authenticating or processing (Maya refuses the cancel then): the order stays `accepted` and the items stay held, the consumer's page shows "Confirming payment…" (02 P7), and each later run tries again, so the order ends `paid` when Maya confirms it, or `payment_expired` once the attempt has failed. The 2 minutes (`PAY_GRACE_MS`) let a payment finished just before `pay_by` be confirmed | The status guard makes a second run, or a vendor who answered first, a no-op: catch the 409 and move on. The API refuses late accepts and payments on its own, so a stopped worker only delays the emails |
| `book-delivery` | Sent by `changeOrderStatus` `pay` and by rebook, in the transaction (`{ db: fromPrisma(tx) }`), with `singletonKey: deliveryId` | `{ policy: 'exclusive', retryLimit: 5, retryDelay: 20, retryBackoff: true, retryDelayMax: 300, expireInSeconds: 120 }` (03 §3.4) | For API providers only (`test_courier`, `grabexpress`), as 03 §3.4: `start_booking` (attempts + 1), call the provider's book, then `book`. When the provider confirmed nothing was created: `retry_booking` and throw so pg-boss retries. After the third attempt (proposed), or on a permanent or unclear error, `hand_to_staff` | Does nothing unless the delivery is `pending`. A delivery found in `booking` was interrupted mid-call, so it goes `hand_to_staff` and is never booked again blindly. GrabExpress doesn't dedupe by our reference, so an unclear outcome is checked with the provider first (03 §7.3) |
| `refresh-deliveries` | `'* * * * *'`, every minute (03 §3.4) | default | Deliveries of providers that can be asked for a status (`test_courier`, `grabexpress`), in `booked`, `rider_assigned` or `picked_up`, oldest updated first, at most 50 (B8 dropped "not updated for 1 minute": no webhook is wired, 03 §3.4): ask the provider, and apply any forward change with `source: 'job'`, one step at a time. `pending` or `booking` deliveries of any API provider not updated for 10 minutes: `hand_to_staff` | Same rules as webhooks (3.4): the same or an earlier status changes nothing. A safety net for missed webhooks |
| `cancel-stray-delivery` | Sent by the GrabExpress webhook for a booking we don't hold whose `merchantOrderID` is ours (03 §7.5) | default | Cancels that booking at GrabExpress and logs it on our delivery | Only for a `deliveryID` no delivery row holds |
| `orders-end-of-day` | `'30 0 * * *'` with `{ tz: 'Asia/Manila' }`, 00:30, before the 03:00 retention (worker.ts:45) | default | Deliveries still active for orders placed before today's Manila midnight: `hand_to_staff`, note "Still open at the end of the market day". One `staff_alert` (reason `end_of_day`) to staff listing them | Guarded on the active statuses; a second run finds nothing. Sold-out flags need no job: `sold_out_until` is a time (2.4) |
| `retention` (existing) | unchanged, 03:00 Manila (worker.ts:45-49) | unchanged | After `purgeExpiredPaymentRecords`, call the new `purgeExpiredOrderRecords(prisma)` (section 9) | Like the existing job: the second run finds nothing to purge (`test/integration/jobs.int-spec.ts:142`) |

Webhooks are handled in the API request, not queued: each is one short transaction (5.6).

## 7. Notifications

Each type is an `ALTER TYPE "notification_type" ADD VALUE` (2.3) and a template in `src/notifications/templates/render-email.tsx`, queued with `OutboxService.queue` (outbox.service.ts:23-32) in the transaction of the change. Every row sets `relatedEntityType: 'order'` (or `'delivery'`) and `relatedEntityId`, which the retention job uses (section 9). Vendor emails go to the vendor's `users.email`; consumer emails to the consumer's; staff alerts to `STAFF_ALERT_EMAILS`, or, when it is empty, every user with `is_admin` and no `deleted_at` (00 §4).

Where one change concerns both sides, one type is sent twice with `audience: 'consumer' | 'vendor'` in the payload, and the template words it for each.

| Type (new) | Trigger | Recipient | Payload beyond `name`, `url`, `supportEmail` |
|---|---|---|---|
| `order_placed` | Order placed (5.4) | Vendor and consumer (02 §5) | `audience`, `orderNumber`, `eventName`, `shopName`, `items` (name x quantity), `subtotal`, `acceptBy`; `dropoffBarangay` (vendor); `total` (consumer) |
| `order_accepted` | `accept` | Consumer | `orderNumber`, `shopName`, `total`, `payBy` |
| `order_declined` | `decline` | Consumer | `orderNumber`, `shopName`, `reasonLabel`, `note` |
| `order_expired` | `expire` | Consumer and vendor | `audience`, `orderNumber`, `shopName` |
| `order_canceled` | `cancel` | The other side (3.2): the vendor when the consumer cancels, the consumer when the vendor cancels, both when staff or the system cancel | `audience`, `orderNumber`, `eventName`, `shopName`, `canceledBy` (`consumer`, `vendor`, `staff`, `system`), `reason` |
| `order_payment_expired` | `expire_payment` | Consumer and vendor | `audience`, `orderNumber`, `shopName` |
| `order_paid` | `pay` | Consumer (receipt) and vendor (prepare it) | `audience`, `orderNumber`, `shopName`, `items`, `subtotal`, `deliveryFee`, `total` (consumer); `vendorAmount` (vendor) |
| `delivery_rider_assigned` | `assign_rider` | Consumer and vendor (02 §5, 03 §8.2) | `audience`, `orderNumber`, `riderName`, `vehiclePlate`, `trackingUrl` |
| `delivery_picked_up` | `pick_up` | Consumer | `orderNumber`, `trackingUrl` |
| `order_completed` | `complete` | Consumer and vendor | `audience`, `orderNumber`, `shopName` |
| `order_failed` | Order `fail` | Consumer and vendor | `audience`, `orderNumber`, `shopName`, `reason` |
| `staff_alert` | A `staff_maxim` delivery to book, `hand_to_staff`, a checkout that couldn't be created or a paid amount that doesn't match (03 §2.2, §2.4.4), a late payment, the end-of-day list | Staff (`STAFF_ALERT_EMAILS`) | `reason` (`to_book`, `needs_staff`, `payment_problem`, `late_payment`, `end_of_day`), `orderNumbers`, `lastError`, `url` (the console) |

Payloads never carry a full dropoff address or a phone number (section 9). The URL points to the page that needs action: `/orders/<id>`, `/vendor/orders/<id>`, `/admin/deliveries/<id>` (02 names the pages).

Order emails say the prototype runs in test mode: no real money moved (02 writes the copy, following docs/design-brief.md §4).

## 8. Config

Added to `appConfig()` in `src/config.ts:3-30`, in its style: an environment variable with a default, and a one-line comment saying what it is.

```ts
    // Ordering and delivery (docs/event-shop/00-overview.md §4).
    orderAcceptMinutes: Number(process.env.ORDER_ACCEPT_MINUTES ?? 5),
    orderPayMinutes: Number(process.env.ORDER_PAY_MINUTES ?? 10),
    // The one extension a consumer can take in the last minute of paying.
    orderPayExtensionMinutes: Number(process.env.ORDER_PAY_EXTENSION_MINUTES ?? 5),
    // No new orders this long before the market closes for the day.
    orderCutoffMinutes: Number(process.env.ORDER_CUTOFF_MINUTES ?? 60),
    // Proposed (CR-10). Applied to the goods subtotal, not to delivery.
    orderCommissionRate: process.env.ORDER_COMMISSION_RATE ?? '0.10',
    // Non-food first: products in these categories can't be ordered.
    orderExcludedCategorySlugs: (process.env.ORDER_EXCLUDED_CATEGORY_SLUGS ?? 'food-and-drinks').split(',').map((s) => s.trim()).filter(Boolean),
    // Which provider new deliveries use. maxim_business is reserved.
    deliveryProvider: process.env.DELIVERY_PROVIDER ?? 'test_courier',
    // Seconds between the test courier's steps (03 §3.8).
    testCourierStepSeconds: Number(process.env.TEST_COURIER_STEP_SECONDS ?? 60),
    // The distance-based delivery fee (00 §4, Delivery fee). Starting values from the fare research, calibrated with staff's Maxim quotes.
    deliveryBaseFee: process.env.DELIVERY_BASE_FEE ?? '50',
    deliveryBaseKm: process.env.DELIVERY_BASE_KM ?? '2',
    deliveryPerKm: process.env.DELIVERY_PER_KM ?? '7',
    // Turns straight-line distance into an estimate of road distance. Calibrated against real fares (B7).
    deliveryRoadFactor: process.env.DELIVERY_ROAD_FACTOR ?? '1.4',
    deliveryMinFee: process.env.DELIVERY_MIN_FEE ?? '50',
    // Longer trips can't be ordered. Road km.
    deliveryMaxKm: process.env.DELIVERY_MAX_KM ?? '15',
    // The fee is rounded up to the nearest multiple of this, in pesos.
    deliveryRoundTo: process.env.DELIVERY_ROUND_TO ?? '5',
    // Addresses outside these cities can't be used.
    deliveryAreaCities: (process.env.DELIVERY_AREA_CITIES ?? 'Davao City').split(',').map((s) => s.trim()).filter(Boolean),
    // Who gets staff alerts. Empty means every admin.
    staffAlertEmails: (process.env.STAFF_ALERT_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    // Test mode only: the API refuses to start otherwise.
    paymentsMode: process.env.PAYMENTS_MODE ?? 'test',
    // Maya Checkout's sandbox (03 §2.6, §2.7). Shared public test keys, but config: never in code.
    mayaPublicKey: process.env.MAYA_PUBLIC_KEY ?? '',
    mayaSecretKey: process.env.MAYA_SECRET_KEY ?? '',
    // Pinned to the sandbox; only the end-to-end test's local fake changes it.
    mayaApiBase: process.env.MAYA_API_BASE ?? 'https://pg-sandbox.paymaya.com',
```

The commission rate and the delivery fee values stay strings, so they become `Prisma.Decimal` without passing through a float. The delivery defaults are 00 §4's starting values, to adjust once staff have Maxim quotes (04 §5 Q6). `food-and-drinks` is the slug the categories migration inserts (`migrations/20261113085237_product_categories/migration.sql:8`). GrabExpress keys are named in 03 and added the same way.

| Key | Default | Valid values | Refused at start when |
|---|---|---|---|
| `ORDER_ACCEPT_MINUTES` | 5 | integer 1 to 60 | out of range or not an integer |
| `ORDER_PAY_MINUTES` | 10 | integer 1 to 45 | same |
| `ORDER_PAY_EXTENSION_MINUTES` | 5 | integer 0 to 15 (0: no extension). With `ORDER_PAY_MINUTES`, at most 60, so the window fits in a Maya checkout's hour | same |
| `ORDER_CUTOFF_MINUTES` | 60 | integer 0 to 240 | same |
| `ORDER_COMMISSION_RATE` | 0.10 | decimal, at least 0 and below 1, at most 4 places (`numeric(5,4)`) | otherwise |
| `ORDER_EXCLUDED_CATEGORY_SLUGS` | `food-and-drinks` | comma-separated slugs | never at start (the API may boot without a database, boss.service.ts:14-15); an unknown slug makes ordering refuse (5.4 step 4) |
| `DELIVERY_PROVIDER` | `test_courier` (B8) | `test_courier`, `staff_maxim`, `grabexpress` | anything else; `maxim_business` gets "maxim_business is reserved and not built yet"; `test_courier` unless `PAYMENTS_MODE=test` |
| `TEST_COURIER_STEP_SECONDS` | 60 | integer 1 to 3600 | otherwise |
| `DELIVERY_BASE_FEE` | 50 (00 §4) | decimal above 0 | never: an empty or invalid value turns ordering off (below) |
| `DELIVERY_BASE_KM` | 2 | decimal above 0, below `DELIVERY_MAX_KM` | same |
| `DELIVERY_PER_KM` | 7 | decimal above 0 | same |
| `DELIVERY_ROAD_FACTOR` | 1.4 (calibrated) | decimal, at least 1 | same |
| `DELIVERY_MIN_FEE` | 50 | decimal above 0 | same |
| `DELIVERY_MAX_KM` | 15 | decimal above `DELIVERY_BASE_KM`, below 10,000 (`delivery_distance_km` is `numeric(6,2)`) | same |
| `DELIVERY_ROUND_TO` | 5 | decimal above 0 | same |
| `DELIVERY_AREA_CITIES` | `Davao City` | comma-separated city names, at least one | empty |
| `STAFF_ALERT_EMAILS` | empty (every admin) | comma-separated emails | an entry that isn't an email |
| `PAYMENTS_MODE` | `test` | `test` | anything else |
| `MAYA_PUBLIC_KEY`, `MAYA_SECRET_KEY` | empty | empty, or `pk-...` and `sk-...` (letters and digits) | another shape. Sandbox and production keys look alike, so the host is the guard (03 §2.7) |
| `MAYA_API_BASE` | `https://pg-sandbox.paymaya.com` | exactly that origin, or `http` on `localhost` or `127.0.0.1` (the end-to-end test's fake) | anything else; `pg.maya.ph` and `pg.paymaya.com` are named as Maya's production |

Validation: a new exported `assertOrderConfig(config = appConfig())` in `src/config.ts` throws one `Error` listing every bad key. Its payment checks are 03's `assertPaymentsTestMode` (03 §2.7). Call it first thing in `bootstrap()` (`src/main.ts:6`) and at the top of `src/worker.ts`, so a bad value stops the process before it serves anything. With the Maya keys empty, the API starts and `POST /api/orders/:id/pay` answers 503. `STAFF_ALERT_EMAILS` entries are not checked at start (shortcut: a typo means that address gets nothing; every admin is used only when it is empty).

The seven delivery fee keys are left out of `assertOrderConfig` (00 §4: missing fee config never stops the app). A new `deliveryFeeConfig(config = appConfig())` parses them into the `DeliveryFeeConfig` of 5.8, or returns null when any is empty or invalid, and never throws. The API calls it once at start and logs one error naming the bad keys. While it is null, the quote and place order answer 503 "Ordering is temporarily unavailable" (5.4) and the market page has `ordering.enabled: false` (5.2). The worker never reads the fee keys: the orders it handles already have their fee locked.

**Web: the Maps key** (00 §4, Q16). `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (new) is an environment variable of the web app, read only by the address form (02 P4), with an empty default in `apps/web/.env.example`. It is public by design, because the Maps JavaScript API runs in the browser, so it is restricted in Google Cloud: HTTP referrers limited to the web app's own origins, and APIs limited to the Maps JavaScript API and Places API (New). The API needs no Maps key: the barangay lookup and the Plus Code run offline (5.3). When it is empty (Google Maps needs billing), development and production show a MapLibre GL JS map with OpenFreeMap tiles instead, with place search through `GET /api/me/addresses/search` (LocationIQ, `LOCATIONIQ_KEY` on the API, no search box without it). The pin rules are the same: confirm, barangay from the pin, Davao City only (`docs/architecture.md` §8.1, decided 2026-11-29).

## 9. Audit, retention and privacy

### 9.1 Audit rows

Through `writeAuditLog` (`src/audit/audit-log.ts:7-19`), for user actions only (3.1):

| Action | Entity | Actor | `changes` | `reason` |
|---|---|---|---|---|
| `order.accept` | `order` | vendor | `{ status: { from, to } }` | |
| `order.decline` | `order` | vendor | status | the reason code |
| `order.cancel` | `order` | consumer, vendor or staff; for a system cancel, the admin or organizer whose action caused it | status | the vendor's, staff's or system's reason |
| `order.complete` | `order` | staff (only when staff marked it delivered) | status | |
| `order.fail` | `order` | staff | status | staff's reason |
| `order_payment.refund` | `order_payment` | staff | status | staff's note |
| `delivery.<action>` | `delivery` | staff | status | staff's note |

`changes` holds statuses only: never names, phones, addresses, rider details or amounts. Placing an order and product edits write no audit row, as vendor profile edits write none (`src/onboarding/onboarding.service.ts:101-120`).

### 9.2 Snapshots and who sees them

`orders.pickup_snapshot` (copied at placement):

| Key | From | Personal data |
|---|---|---|
| `shopName` | `vendor_profiles.shop_name` | |
| `vendorName` | the vendor's `users.full_name` | yes |
| `vendorPhone` | the vendor's `users.phone` | yes |
| `slotLabel` | the assignment's slots, joined as `slotLabel()` does, plus the section when there is one, for example "A3, A4 (Section B)" (03 §4.2) | |
| `eventName`, `venueName`, `addressLine`, `barangay`, `city`, `province` | `events` (schema:412, 418-421; `barangay` from 2.3) | |
| `landmark`, `plusCode` | `events.landmark`, `plus_code` (2.3) | |
| `latitude`, `longitude` | `events` (schema:422-423), 6 decimals | |
| `mapsUrl` | `googleMapsUrl(latitude, longitude)` in `shared/addresses.ts`: `https://www.google.com/maps/search/?api=1&query=<lat>%2C<lng>` (00 §4, staff handoff) | |
| `entryNotes` | `events.ingress_info` (schema:432) | |

`orders.dropoff_snapshot` (copied from the address): `label`, `recipientName`, `phone`, `addressLine`, `landmark`, `barangay`, `city`, `latitude`, `longitude`, `plusCode`, `mapsUrl` (built the same way), `notes`. All of it is personal data.

These keys are the ones 03 §4.2 reads. Who sees what: the consumer sees their dropoff and the pickup without `vendorName` and `vendorPhone`. The vendor sees the recipient's first name, the dropoff `phone`, and the dropoff `barangay` and `city` (5.5), so they can reach the consumer about a problem with the order (Glenn, 2026-11-29). The checkout and the order page tell the consumer so (02 P5, 00 §4). Staff see both in full, to book. The provider receives both (the API request, or staff typing them into Maxim), which the checkout's privacy notice tells the consumer about (5.4); the basis is the contract (00 §4).

### 9.3 Retention

The schedule is 00 §4's retention table (proposed, pending the lawyer): financial records are kept, and the personal data in them is removed on its own schedule. New `purgeExpiredOrderRecords(prisma, now)` in `src/jobs/retention.ts`, called by the existing 03:00 job after `purgeExpiredPaymentRecords`, works one order per transaction (like retention.ts:29-31). Each order's clock starts at its **end**: `completed_at` for a delivered order, otherwise the time of its final status (`failed_at`, `declined_at`, `expired_at`, `canceled_at` or `payment_expired_at`). Orders still `placed`, `accepted` or `paid` are never touched. The periods are constants in the file, with a comment pointing to 00 §4.

| After the order's end | Record | What happens | What stays |
|---|---|---|---|
| 30 days | `orders` snapshots | Phone numbers (`vendorPhone`, `phone`) and map pins (`latitude`, `longitude`, `plusCode`, `mapsUrl`) removed from `pickup_snapshot` and `dropoff_snapshot` | Names, landmark, barangay, city and the rest, until 2 years |
| 30 days | `deliveries` | `rider_name`, `rider_phone`, `vehicle_plate`, `tracking_url`, `last_error` set to null | Provider, status, fee lines (`quote_amount`, `fare_amount`), timestamps, `external_ref` |
| 30 days | `delivery_events` | `payload` and `note` set to null (they can hold rider details and addresses). Evidence files get `deleted_at`, and the cleanup job removes the objects (docs/data-model.md:918) | The status trail: kind, statuses, actor, time |
| 30 days | `email_notifications` | Sent rows of the 12 order types for the order and its deliveries deleted, like `PAYMENT_EMAILS` (retention.ts:8, 56-65) | Queued rows |
| 2 years | `orders` | `pickup_snapshot` and `dropoff_snapshot` set to null (`Prisma.DbNull`, as retention.ts:75), so names, barangay and city go. Only `consumer_user_id`, an internal id, still links the order to the buyer | The row, items, statuses, amounts, commission, timestamps and `decline_note` (the check in 2.7 needs it), for H1 to H4 and tax |
| 2 years | `delivery_events` | Deleted | |
| 2 years | `audit_logs` | `reason` set to null on `order`, `order_payment` and `delivery` rows (staff text may name people) | Who did what and when (decision R14) |

**Payments:** `order_payments` rows hold no personal data and stay (ID, amount, status, dates: 5 years, 00 §4). `payment_webhook_events` rows 90 days after `received_at` (after reconciliation): `payload` is replaced by its non-personal parts (event id, type, checkout and payment ids, amounts, fees, status and dates) plus `"personalDataRemoved": true`, so the payer's name, email and phone go.

**Five years:** order, item, payment and delivery fee rows stay for 5 years after that tax year's return deadline (00 §4). Deleting them then is for the retention schedule written before a pilot, not for this job. Whether `consumer_user_id` must also be replaced at 2 years ("if tax rules allow") is for the lawyer (04 §5 Q18).

Each step's query only matches rows it hasn't done yet (a snapshot that still has a `phone` key, a delivery with a rider field, a snapshot not null, a payload without `personalDataRemoved`), so a second run finds nothing.

**Not tied to an order:**
- Deleted addresses lose their personal fields at once, in the delete itself (2.6), not by this job. Copies in past orders follow the snapshot rows above.
- Account closed by the user (docs/data-model.md:205-211): the deletion removes the profile, login and `delivery_addresses` within 30 days, unless an order of theirs is still `placed`, `accepted` or `paid` (02 P4) or staff know of a dispute. For a vendor it also sets `deleted_at` on their products and retires the photos. Their orders follow the table above.
- Product photos are public, like vendor photos, and follow the existing cleanup.

Data in backups stays up to 30 more days (docs/architecture.md:232). The 30-day and 90-day periods are business choices, not legal requirements (00 §4).

## 10. Seed data

**Venue names.** The base seed uses real Davao venues (for example Lanang Holiday Flea's venue at seed.ts:251, and malls and markets elsewhere in the file). 04 §2 B0 replaces them all with invented ones. Lanang Holiday Flea's venue becomes "Sampaguita Event Grounds", the name 02's example uses. Venue pins are rounded to two decimals.

Added to `apps/api/prisma/seed.ts` in its style: helpers that return early when a row exists (`user()`, seed.ts:84-98), dates counted from today (seed.ts:482-487), Manila times through `at()` (seed.ts:181), demo pictures through `demoFile()` (seed.ts:73-77), and a header comment listing every account and state (seed.ts:1-36).

**Accounts:**
- `consumer@creavent.test` "Rina Villanueva", phone set, no role, two addresses: Home (default, Matina) and Office (Lanang), with invented street lines ("12 Example St") and landmarks ("beside the green gate, near Purok 5 chapel"), `pin_source` `drag`, `pin_confirmed_at` set, and coordinates rounded to two decimals (about 1 km), so no seeded pin points at a real house or venue. Their barangay, PSGC code, city and Plus Code come from the lookup (5.3), as for any save, so the barangay is whichever one holds the rounded pin.
- `consumer2@creavent.test` "Marco Tan", no phone and no address, to show the "Add your mobile number" and "Add an address" steps.
- `vendor33@creavent.test` "Kape Dabaw", category Food and drinks only, to show products that can't be ordered.
- `admin@creavent.test` (seed.ts:153) is the staff member on every staff action.

**Slot price visibility:** the seed's `event()` helper (seed.ts:187-205) creates events after the migration, so they get the new default `approved_vendors`. Set `slotPriceVisibility: 'all_vendors'` explicitly on Matina Night Flea and Tiangge Christmas Bazaar (its waiting vendors have preferred slots), and leave Lanang Holiday Flea (`vendor_preference`, seed.ts:14-15) on `approved_vendors`. There vendor2@ (submitted) sees no prices, vendor4@ (approved) sees them, vendor5@ (declined) and vendor3@ (withdrawn) don't, and organizer2@ with a vendor role added sees none (add `vendor` to organizer2@, the rival case).

**A live market:** "Kalachuchi Weekday Market" at "Kalachuchi Covered Court" (both invented: the seed holds no real venue, 04 §2 B0), organizer@, announced, running from today to 6 days from now (7 calendar days, the most the check in `migrations/20261114070610_events/migration.sql:90-98` allows), 06:00 to 23:30 daily, with a venue pin rounded to two decimals, 7.07, 125.61 (ordering needs one, 00 §4), an invented landmark ("Beside the covered court's main gate"), its barangay, PSGC code and Plus Code from the lookup (2.3), and `ordering_enabled` on. Unlike other events, the seed resets its dates, its status and `ordering_enabled` on every run, so `pnpm db:seed` always leaves a market that takes orders between 06:00 and 22:30 Manila (`ORDER_CUTOFF_MINUTES` 60) for the next 7 days. Seed again before a demo that is later than that. Reserved assignments (`seedAssignment()`, seed.ts:386-454) for vendor@ (Lola's Ukay, preloved), vendor7@ (Kalye Kicks), vendor6@ (Habi Mindanao, crafts), vendor4@ (Paper Bayani) and vendor33@ (Kape Dabaw). The first four have `orders_enabled_at` set; vendor33@ leaves it null, so its products show as "Buy at the booth" for both reasons. The demo seed (B7) adds vendor2@ (Tahi-Tahi PH, K-06), vendor3@ (Thrift Kingdom, K-07, Vintage), vendor5@ (Tanim Plant Co., K-08, Plants) and organizer2@'s Tiangge Finds (K-09), all with `orders_enabled_at` set, and the Vintage and Plants categories on the event.

**Products** (photos from `prisma/seed-images/products/`, sample photos, fictional; `prepareImages('products', 'product_photo')` and `seedFileId('product', <product id>)`, one photo per live product, also added to a catalog seeded before photos):
- Lola's Ukay: 6 preloved items, one sold out today, one inactive, one deleted (no photo).
- Kalye Kicks: 4 sneakers. Habi Mindanao: 5 woven items (the T'nalak table runner has no photo, for the no-photo state). Paper Bayani: 3.
- Kape Dabaw: 3 food products (listed, not orderable).
- Demo seed (B7): Tahi-Tahi PH 3 (Handmade and crafts), Thrift Kingdom 2 (Vintage), Tanim Plant Co. 3 (Plants), Tiangge Finds 4 (Preloved clothing).

**Demo pictures (B7):** the nine shops above use their booth photo (`prisma/seed-images/shops/<slug>`) as the vendor's avatar, which is also the shop's picture, and eight events get a named cover (`coverFor` in seed.ts). A named photo replaces no picture or the picture an earlier seed gave (`replacesSeedPicture`), never one a person uploaded, and has its own file id, because public pictures are cached for a year. The replaced file is retired as the app does (`retireFiles`), and the cleanup job removes it.

**Orders** at the live market, made once (skipped when the market already has orders), with matching timestamps and snapshots:

| Order status | Consumer, booth | Payment rows | Delivery rows |
|---|---|---|---|
| `placed` | consumer@, Lola's Ukay | | |
| `accepted` | consumer@, Kalye Kicks | `pending` | |
| `accepted` (checkout couldn't be created) | consumer@, Paper Bayani | `failed` | |
| `declined` (`out_of_stock`) | consumer@, Habi | | |
| `declined` (`other`, with a note) | consumer@, Paper Bayani | | |
| `expired` | consumer@, Habi | | |
| `canceled` (from placed, `canceled_by` consumer) | consumer@, Lola's Ukay | | |
| `canceled` (from accepted, `canceled_by` vendor, "Accepted by mistake") | consumer@, Paper Bayani | `expired` | |
| `canceled` (from placed, `canceled_by` system, "The vendor is unavailable") | consumer@, Habi | | |
| `payment_expired` | consumer@, Kalye Kicks | `expired` | |
| `paid`, 12 orders | consumer@, spread over the booths | `paid` | one each: `staff_maxim` in `needs_staff` (unclaimed), `needs_staff` (claimed by admin@), `booked`, `rider_assigned`, `picked_up`, `canceled`; `grabexpress` in `pending`, `booking`, `booked`, `rider_assigned`, `picked_up`, `needs_staff`. The `grabexpress` `failed` delivery sits on another `paid` order (staff haven't closed it yet) |
| `completed`, 2 orders | consumer@ | `paid` | `staff_maxim` `delivered`; `grabexpress` `delivered` |
| `failed` | consumer@, Habi | `refunded` | `staff_maxim` `failed` |
| `canceled` with a late payment (`canceled_by` consumer) | consumer@, Kalye Kicks | `paid` (shows under `needsRefund`) | |

So every `order_status`, every `order_payment_status`, and every `delivery_status` each built provider uses appear (`staff_maxim` goes from `pending` straight to `needs_staff` and never uses `booking`, 00 §4). No `maxim_business` deliveries (reserved). Each delivery gets `delivery_events` rows that match its path: `job` rows for creation and `grabexpress` booking, `webhook` rows with `provider_event_id` and a sample payload for `grabexpress`, `staff_action` rows by admin@ for `staff_maxim`. No evidence files, like seeded applications have no document files (seed.ts:319).

**Delivery fees in the seed.** consumer@'s address pins are Home 7.06, 125.59 (Matina, 2.47 km in a straight line from the live market's 7.07, 125.61) and Office 7.10, 125.63 (Lanang, 4.00 km), and the seeded orders use both. Each order's `delivery_distance_km` is that distance times `DELIVERY_ROAD_FACTOR`, and its `delivery_fee` is what `computeDeliveryFee` (5.8) gives with the config at seed time, basis `formula`; `grabexpress` orders get a sample courier quote, basis `courier_quote`. With the default config that is Home 3.46 km for ₱65 (50 + 7 x 1.46 = 60.22, rounded up) and Office 5.60 km for ₱80 (50 + 7 x 3.60 = 75.20, rounded up). The seed still computes these rather than hard-coding pesos, so they follow the config, and it stops with an error when `deliveryFeeConfig` is null (section 8). Like any order, a seeded order keeps its fee after a config change.

**Live states on every run:** `placed` and `accepted` orders expire within minutes of seeding (the `expire-orders` job). On each run, if consumer@ has no `placed` order at the live market, the seed adds a fresh `placed` one and a fresh `accepted` one with a `pending` payment, with `accept_by` and `pay_by` counted from now with the config minutes.

Update the final log line (seed.ts:1411-1413) with consumer@, consumer2@ and vendor33@.

## 11. Tests

Following docs/development-plan.md §7: integration tests (Vitest and Testcontainers) for every status change and rule, written before the code; a who-can-call test per endpoint; unit tests for pure logic; a database test per check or partial index. Files go in `apps/api/test/integration/` with the existing helpers (`createTestApp`, `signInAs`, `agent` in `test/integration/app.ts`; factories in `test/integration/factories.ts`; `resetDatabase` in `test/integration/db.ts`). Factories to add: `createProduct`, `createAddress`, `createLiveMarket` (an announced event running now, with a reserved vendor), `createOrder(status)`, `createDelivery(provider, status)`.

**Unit (`*.spec.ts` next to the code):**
- `shared/orders.spec.ts` `marketDayWindow`: before opening, at opening, one minute before the cutoff, at the cutoff, after closing, the day before the first day, the day after the last, a multi-day event's middle day, midnight Manila versus UTC, a cutoff of 0.
- `src/orders/order-money.spec.ts`: commission rounding half up (₱333.33 x 0.10 = ₱33.33; ₱0.05 x 0.10 = ₱0.01), total = subtotal + fee, no float drift on ₱0.10 x 3.
- `src/orders/delivery-fee.spec.ts` `computeDeliveryFee`, with test values passed in, never the real config: a trip of exactly `BASE_KM` costs `BASE_FEE`; each kilometre after it adds `PER_KM`; a short trip whose fee falls below `MIN_FEE` costs `MIN_FEE`; a fee that isn't a multiple of `ROUND_TO` rounds up, never down (₱61 to ₱65, ₱65 stays ₱65); exactly `MAX_KM` is in range and 0.01 km over it isn't; the road factor multiplies the straight-line distance; the haversine of two known points (1 degree of latitude is about 111.19 km); the distance is rounded to 2 decimals before the fee is worked out.
- `src/config.spec.ts` `assertOrderConfig`: each bad value from the table in section 8 that stops the start is refused, including `sk_live_...`, `PAYMENTS_MODE=live` and `DELIVERY_PROVIDER=maxim_business`; the defaults pass. `deliveryFeeConfig`: the defaults parse; an empty delivery value, one of 0 or below, `DELIVERY_ROAD_FACTOR` below 1, and `DELIVERY_MAX_KM` not above `DELIVERY_BASE_KM` each give null, and `assertOrderConfig` doesn't throw for any of them.
- `render-email.spec.ts`: one case per new type and `audience`, subject and link (as `src/notifications/templates/render-email.spec.ts:7-20`).

**`slot-price-visibility.int-spec.ts`.** For each viewer below, on an `all_vendors` and an `approved_vendors` event, assert `pricesHidden` and that no `feeRange`/`price` key exists when hidden, on `GET /api/vendor/events`, `GET /api/events/:slug` (vendor view), `GET /api/vendor/events/:slug/apply` (a `vendor_preference` event) and `GET /api/vendor/applications/:id/slots`:

| Viewer | `all_vendors` | `approved_vendors` |
|---|---|---|
| Signed out, or no role | public view, no prices (unchanged) | same |
| Vendor role, no profile | prices on the event page | hidden |
| Vendor, no application | prices | hidden |
| Vendor, `submitted` | prices | hidden |
| Vendor, `approved` (no slot, assigned, reserved) | prices | prices |
| Vendor, `declined`, `withdrawn` or `removed` | prices | hidden |
| Vendor approved at another event only | prices | hidden |
| Organizer of another event who added the vendor role (the rival) | prices | hidden |
| The event's organizer | prices | prices |
| The event's organizer with `?as=vendor` (Preview as vendor) | prices | hidden |
| Admin | prices | prices |
| Suspended vendor (browse only) | prices | by their application, as above |

Also: `PUT .../slot-settings` saves `priceVisibility` and `GET` setup returns it; another organizer can't change it (404); a new event defaults to `approved_vendors`; the migration leaves an existing event `all_vendors` (`database` test on the column default); public endpoints still have no price fields.

**`products.int-spec.ts`:** a non-vendor and a vendor without a profile get 403; a suspended vendor can list, not change; another vendor's product is 404; a category the vendor doesn't sell is 400; a fifth photo, someone else's file, or a `vendor_photo` file is 400; sold out sets the next Manila midnight and reads not sold out after it; delete keeps order items readable; reorder needs exactly the live ids; sold out answers `waitingOrderCount`, counting only the vendor's `placed` orders that hold the product; each change asks for the vendor and live event tags (as `test/integration/public-refresh.int-spec.ts`).

**`market.int-spec.ts`:** 404 for draft, hidden, open to vendors, canceled and pop-up events; shows only reserved vendors and their active, not deleted products; a suspended or deleted vendor is left out; food products carry `orderableCategory: false`; (B4: the ordering fields are tested on the live endpoint in `orders-place.int-spec.ts`: a booth with `orders_enabled_at` null has `takingOrders: false`; `ordering_enabled` off, no venue pin, or an invalid `DELIVERY_PER_KM` give `enabled: false`; `deliveryFeeFrom` is `DELIVERY_BASE_FEE` with `staff_maxim` and null with `grabexpress`); the tags list the event and each vendor.

**`addresses.int-spec.ts`:** signed out 401; another user's address 404; a bad phone or coordinates 400; a pin outside every barangay of `DELIVERY_AREA_CITIES` (for example on Samal) 400 on `locate` and on save; `locate` answers the barangay, PSGC code, city and Plus Code of a pin in Davao City and stores nothing; a save stores those from the pin, never from the request; no landmark 400; `pinConfirmed` missing 400; `gpsAccuracyM` with a `search` or `drag` pin 400 (and the database check refuses it); the pin is stored to 6 decimals; the eleventh is 409; first is default; one default only (database test on the partial index); deleting keeps the row with every personal field cleared (database test on the check), leaves past orders' snapshots as they are, and moves the default; an edit racing a delete answers 404.

**Unit, `src/accounts/address-location.spec.ts`:** a point inside a known barangay of the fixture GeoJSON gives its name, PSGC code and city; a point on a shared edge gives one barangay; a point in the sea or on Samal gives none; a known pin gives its known Plus Code.

**The quote, in `orders-place.int-spec.ts` (`describe('the quote')`):** signed out 401; neither an address nor items 400; someone else's or a deleted address 404; an address outside `DELIVERY_AREA_CITIES` refused; a vendor without a `reserved` assignment at the event, or not taking orders, 409; outside the ordering window 409; without an address, it answers the items and subtotal with no `delivery` and `total` null; without items, an address in range answers only `delivery`, with `inRange: true`, the fee `computeDeliveryFee` gives, the distance and basis `formula`; with items, it also answers the items, subtotal and total, an item from another booth is 400 and an item that can't be ordered 409; one over `DELIVERY_MAX_KM` answers `inRange: false` and no fee; with `grabexpress` it answers the fake provider's quote with basis `courier_quote`, a courier refusal answers `inRange: false`, and a provider error 503; another address gives that address's fee; an app started with an invalid delivery fee key answers 503 "Ordering is temporarily unavailable".

**`orders-place.int-spec.ts`**, one test each: signed out 401; legal pending 403; no phone 403; someone else's address 404; the vendor ordering from their own booth 403; items from two booths 400; quantity 0 and 21 400; ordering before opening, after the cutoff, on a day outside the event, on a `completed`, hidden or `open_to_vendors` event, and at a pop-up: 409; a vendor whose assignment is `assigned` or ended, whose role is suspended, or whose `orders_enabled_at` is null: 409; an event with `ordering_enabled` off or no venue pin: 409; an inactive, deleted or sold-out product 409; a Food and drinks product 409; an unknown slug in `ORDER_EXCLUDED_CATEGORY_SLUGS` 503; a changed price 409 with the new prices; a changed delivery fee 409 with the new quote; a deleted address or one outside `DELIVERY_AREA_CITIES` refused; an address over `DELIVERY_MAX_KM` 409 "Too far for delivery from this market"; a second waiting order at the same booth 409 (two requests at once, one wins); the eleventh order in an hour 429; an app started with an invalid delivery fee key answers 503 "Ordering is temporarily unavailable" here while `GET /api/orders` and the vendor inbox still work; a good order stores locked prices, the delivery fee with `delivery_distance_km` and `delivery_fee_basis` (`formula` for `staff_maxim`, `courier_quote` for `grabexpress`), the commission rate and amount, the total, both snapshots, `courier_consent_at` and `accept_by`, and queues `order_placed` to both sides; a config change never changes a placed order's fee (place an order, start a second test app with other `DELIVERY_*` values: the order's fee, distance and basis are unchanged, and a new quote uses the new values).

**`orders-status.int-spec.ts`:** every row of 3.2, allowed and refused:
- accept and decline by the owner; by another vendor 404; by the consumer 403 or 404; after `accept_by` 409; when already answered 409; accept on a hidden event or ended assignment 409; decline `other` without a note 400 (and the database check refuses it).
- cancel from `placed` and `accepted` by the consumer, by the vendor with a reason (vendor route), by staff with a reason (admin route), and by the system when the event is hidden or canceled or the vendor role is suspended; by another consumer or another vendor 404; with a `paid` payment 409; it expires the pending payment; each sets `canceled_by` to the canceller (`consumer`, `vendor`, `staff`, `system`) and the response carries `canceledBy`; each emails the other side.
- the vendor inbox: `orderingNow` lists a market inside its ordering window and is empty before opening, after the cutoff and for an assignment that isn't `reserved`; `serverTime` and `payMinutes` are present; each order carries `recipientFirstName`, `recipientPhone`, `dropoffBarangay` and `dropoffCity`, and no other dropoff field (no address line, landmark, pin or notes).
- accept sets `pay_by` and creates one `pending` payment row, and calls no provider.
- fail by staff only (vendor and consumer get 403 on the admin route); refused with an active delivery; needs a reason.
- accept and the expire job at once: exactly one wins.
- each change writes its audit row; system changes write none; each queues its emails.

**`order-payments.int-spec.ts`** (B5, with `FakeMaya`, 03 §10.1): accept sets `pay_by` and a `pending` payment for the total; Pay makes one checkout in pesos with no buyer and reuses it while open; Pay after `pay_by`, on a `placed` order, and on someone else's order (404); 503 on a Maya error, and after a create that timed out the next Pay cancels the stray and starts over with a new reference; the check marks the order paid with the method, both emails and the commission as placed, at most once every 5 seconds; a failed or cancelled attempt, then Try again with a new checkout, and a word about the old one ignored; Maya authenticating keeps the items held (no Pay); an amount mismatch is not paid and alerts staff once; the job asks about checkouts not checked for a minute; the webhook applied once with a valid signature, `PAYMENT_FAILED` ending the attempt, 401 for a bad signature, another key, a changed body or a stale timestamp, and 200 with nothing stored for another key holder's checkout; `pay_by` after the grace cancels the checkout and expires the order (emails to both sides), an order with no checkout expires without a Maya call, a refused cancel on a paid checkout ends `paid`, and one in progress stays `accepted` until Maya fails it; the one extension in the last minute only, once; a consumer cancel ends the checkout first, and is refused while confirming and once paid; the vendor's cancel is refused once paid; a payment after a system cancel is a late payment (paid, order canceled, staff alerted).

**`deliveries.int-spec.ts`:** every row of 3.4, allowed and refused (for example `cancel` from `picked_up` is 409); each change writes a `delivery_events` row, staff changes an audit row; `deliver` completes the order and queues `order_completed`; a backward or repeated webhook status is logged and ignored; a duplicate `provider_event_id` is skipped; a provider-reported failure goes to `needs_staff`, not `failed`; a `staff_maxim` delivery goes to `needs_staff` when it is created; a second staff member's claim is 409 unless they take over, and actions by anyone but the claimer are 409; the second active delivery for an order is refused (database test); rebook makes a new row after `canceled` and `failed` and is refused while one is active and for `maxim_business`; non-admins get 403 on every `/api/admin/deliveries` and `/api/admin/orders` route; evidence uploads by a non-admin are refused at the Ask step; an evidence file opens for admins only.

**`order-jobs.int-spec.ts`:** `expire-orders` expires placed orders at `accept_by` and accepted ones only after the grace (counted from the extended `pay_by` when there is one), and a second run does nothing; it never expires an order whose Maya payment is still in progress (`FakeMaya.set(id, 'AUTHENTICATING')`, 03 §10.1), and expires it on a later run once that attempt has failed (in `order-payments.int-spec.ts`, B5); `book-delivery` books once, retries only when the provider confirmed nothing was booked, and hands to staff after the third attempt; it hands a delivery found in `booking` to staff and does nothing for one in any other status but `pending`; `refresh-deliveries` applies forward changes only; `orders-end-of-day` hands old live deliveries to staff once; the retention purge, 30 days after an order's end, removes phones and pins from both snapshots, rider details, delivery event payloads, notes and evidence, and sent order emails, and keeps names, barangay and city; at 2 years it nulls the snapshots and audit reasons and deletes delivery events; 90 days after a payment webhook it strips the payload's personal data; order, item and payment rows and their amounts stay; an order still `placed`, `accepted` or `paid` is never touched; one day before each limit nothing changes; and a second run does nothing (like `test/integration/jobs.int-spec.ts:62-148`); the cleanup job keeps a removed file still used as a product photo or evidence.

**`orders-database.int-spec.ts`:** one test per check in 2.4 to 2.11 refusing a bad row (negative price, a negative `delivery_distance_km`, a total that doesn't add up, a commission above the subtotal, a quantity of 0, a decline reason without `declined`, `canceled_by` without `canceled` (and `canceled` without it), `pay_by` without `accepted_at`, `pay_extended_at` without `accepted_at`, coordinates out of range, a second payment row for one order).

## 12. Issues with 00-overview and open questions

### 12.1 Issues with 00-overview

The names in 00 are used as they are. These are the places where 00 is wrong, incomplete or doesn't fit the code:

1. **Data-model section number.** Settled in 00 §4.
2. **Pop-ups can't take orders.** Settled in 00 §3.
3. **`delivery_status` exits are not all defined.** Settled in 00 §4.
4. **No delivery fee for `staff_maxim`.** Settled in 00 §4 (Delivery fee: the distance formula).
5. **`refunded` has no trigger.** Settled in 00 §4.
6. **"Evidence files" (plural) on `delivery_events`.** Settled in 00 §4.
7. **Columns 00 implies but doesn't name:** `orders.number` (for `ORD-0001`), the per-status timestamps, `orders.fail_reason`, `orders.cancel_reason`, `orders.canceled_by` (the labels name who canceled, 02 §4.1), `order_payments.provider_reference`, `provider_status`, `checked_at` and per-status timestamps, and `deliveries.rider_assigned_at`, `picked_up_at`, `canceled_at`, `failed_at`. All marked (new) above. (`checkout_url` is settled in 00 §4.)
8. **Stale line in 00 §5.** Settled in 00 §5.
9. **`maxim_business` in the enum.** Settled in 00 §4.
10. **Commission rounding.** Settled in 00 §4.
11. **Which steps check the ordering window.** Settled in 00 §4.
12. **Food products on the market page.** Settled in 00 §4.
13. **The consumer decision needs web changes.** It works on the API as it is (5.0), but today's web app sends a role-less user to a role step they can't skip (`apps/web/src/lib/queries.ts:47`, `apps/web/src/lib/onboarding.ts:14`), and email verification drops `next` (`verify-email-result.tsx:22`). 02 must change these.
14. **H1 can't be measured yet.** Settled in B7: `market_view_counts` (2.14), the view endpoint (5.2), and the admin counts page (5.10).
15. **A booking retry steps back.** 00 §4's API-provider path has no move back from `booking`. `retry_booking` (3.4) returns a delivery to `pending` when the provider confirmed nothing was booked, so the job can try again without risking a double booking (03 §3.4).
16. **Nothing sets the venue pin.** Settled in B3a: the Details tab's venue pin (2.3).
17. **`delivery_addresses.deleted_at` is unused.** Settled by 00 §4: a delete keeps the row and clears the personal fields (2.6).

### 12.2 Open questions

Open questions from this file are in `04-build-plan-and-designs.md` §5.
