# Hidden for the beta

Decided 2026-12-06. The beta on creavent.app tests the original idea: organizers run their events, vendors find events and apply, and visitors browse flea markets, bazaars and pop-ups. The event shop (`docs/event-shop/`) is merged and live in the code but not ready to launch:

- No agreement with a delivery courier yet (Maxim, GrabExpress).
- Not yet registered with DTI or SEC.
- No Maya Business account: payments run in Maya's sandbox only.
- The legal review of the terms is still pending.

So every part of the shop a user could see is hidden in production behind one switch, `EVENT_SHOP_ENABLED`. Nothing is deleted: the code, tables and data stay, and staging keeps the shop on for development and demos.

## The switch

- **Name:** `EVENT_SHOP_ENABLED`, a setting on the API and worker (Render) and the website (Vercel). Off in production, on in staging and in local development.
- **Who controls it:** anyone with access to the Render and Vercel dashboards (the founders and whoever deploys). There is no button in the app, so no one can turn it on by mistake.
- **Turning the shop on at launch:** set it to `true` in both places and redeploy, then go back through the list below (terms text, photo labels) and undo what the switch doesn't cover.

## What is hidden, and where

When the switch is off, the API answers "not found" for the shop's endpoints, and the website leaves out every part below.

### Public pages and visitors

| # | Where | What is hidden |
|---|---|---|
| 1 | Home | The "Shop today" section |
| 2 | Event cards (home, Flea markets, Bazaars, Pop-ups, This weekend) | The "Shop online" badge |
| 3 | Event page | The "Shop online" box and its button |
| 4 | Event page, What to expect | The "Online shop" item |
| 5 | `/events/[slug]/shop`, `/events/[slug]/shop/[vendorSlug]`, `/events/[slug]/shop/checkout` | The market shop, product sheet, basket and checkout (page not found) |
| 6 | Vendor page `/vendors/[slug]` | The Products list |
| 7 | Account menu, `/orders`, `/orders/[id]` | "Your orders" and the order pages |
| 8 | Account page, `/account/addresses/*` | The "Delivery addresses" section and its pages |

### Vendors

| # | Where | What is hidden |
|---|---|---|
| 9 | Nav, `/vendor/orders`, `/vendor/orders/[id]` | The Orders inbox, its waiting count, and the order page |
| 10 | Nav, `/vendor/products/*`, the dashboard's "Add a product", the phone link in profile edit | The Products pages, with the "Take orders online" switch and the Vendor Terms checkbox on them |
| 11 | For vendors page | The online shop card (reworded to "coming soon", not hidden) |

The "Products" free-text field in vendor onboarding and profile ("what you sell") stays: it is part of the original idea.

### Organizers

| # | Where | What is hidden |
|---|---|---|
| 12 | Event setup | The "Online ordering" switch |
| 13 | Event setup, venue pin | The note "Online ordering at this event needs it." (the pin stays: the map uses it) |

### Admin

| # | Where | What is hidden |
|---|---|---|
| 14 | Nav, overview | The Deliveries pages and the "Deliveries need staff" count |
| 15 | Nav | The Refunds page |
| 16 | Nav | The Counts page (market page views and orders) |

### Legal text

| # | Where | What changes |
|---|---|---|
| 17 | Terms | "Online orders and delivery" and the Vendor Terms section become a short note that online orders and delivery are coming soon |
| 18 | Privacy notice | Delivery addresses, sharing details with the courier, and the stored basket are removed or marked as applying once the feature launches |

The terms and privacy versions stay `2026-12-05` (decided 2026-12-07): that version had not reached production, so users accept it once, with the beta text. The legal text doesn't read the switch: it is a text change, to be written back at launch from the version in git history.

## Changed for the beta (not only hidden)

- **Vendor page photos.** The shop profile's photos were labelled "Product photos" and shown on the vendor page under "From the stall", after the Products list. For the beta they show the whole shop (products, booth, the experience), under **"A look at the shop"**, as the first section under the shop details. The upload step in onboarding and in profile edit uses the same name and asks for products, booth and event photos. This change stays after launch unless decided otherwise.

## Not affected

- Payments: already test-only. The API refuses to start unless `PAYMENTS_MODE=test` and Maya's sandbox address.
- Order emails and the courier and expiry jobs: they only run when an order exists, and none can be placed.
- Pop-ups: they never take orders.
- Seeded demo data: none in production. The seed refuses to run there unless `ALLOW_SEED=staging` is set on purpose.

## How it was built

- **API:** one guard (`apps/api/src/event-shop.guard.ts`) on the shop's controllers and routes answers 404, including the Maya webhook and the market view counter. The listing's, event page's and vendor's `shopOnline` is false, and the vendor page's `catalog` is empty, so items 1 to 4 and 6 follow from the data. The worker reads the same setting but runs no differently: its shop jobs only act on orders.
- **Website:** the root layout reads the setting on the server and hands it to the client parts (`apps/web/src/lib/event-shop.tsx`). The shop's pages have a layout that answers page not found when it's off (`requireEventShop`).
- **Legal text:** the Vendor Terms section is gone from the terms, so on staging the products page's "Vendor Terms" link (`/terms#vendor-terms`) opens the terms at the top. Write the section back at launch.
