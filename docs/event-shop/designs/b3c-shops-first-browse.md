# B3c: shops-first browse

**Founder review: approved** by Glenn on 2026-11-30, with no changes asked. Built before review, because a founder asked for this direction (2026-11-30).

Last updated: 2026-11-30

## Why

A founder looked at the live site on a phone and asked for "a better UI or setup so users can just directly see shops available in those specific markets and their products ... similar to how foodpanda or grab has it but not too literal with our own twist from creavent".

Before this change:
- **Home (`/`)** listed events by weekend. The market running today looked like any other card, and its shops were two taps and a long scroll away.
- **The market page (`/events/[slug]/shop`)** was a long stack of vendor cards, each with a sideways strip of products. Scanning shops meant scrolling past every product strip.
- **The booth page** had a small avatar, so the booth itself didn't come through.

**Goal:** on a phone, a shopper gets from the home page to "what can I buy right now, from which shops, at which market" in one or two taps. Scanning shops and items feels like a food-delivery app, but stays a market: booths, stall numbers and the market around them, not restaurants.

## What changed

### Home: Shop today

A **Shop today** section sits under the hero and the "Next 7 days" strip, above the filters and the event listing. It shows each flea market or bazaar that runs today and has an online shop (the listing's `shopOnline`), with:
- the market's cover as a small square, its name, the number of shops and the venue. Tapping it opens the market page.
- the **live status**: an "Open now" badge with "Orders until 10:30 PM" and "Delivery from ₱50"; or "Closed now" with "Orders open today, 3 PM" (or tomorrow, or the first day); "Ordering has ended"; or "Buy at the booths" when online ordering is off.
- a **rail of its shops** (only shops with listed products, because the rail is for buying): the booth photo, the stall tag, the name, categories, item count and "Buy at the booth" for a food-only shop or a booth not taking orders now. One tap opens the booth. After 12 shops, **See all 24 shops** ends the rail. From 760 px the rail becomes a grid. The shop count is every shop at the market, the same number as the market page's "Shops", so the two pages agree.

The rest of the home page is unchanged. The section shows only on the plain list (no search, filter or calendar), because a filtered list is a search for events.

**Why "runs today" and not "taking orders now":** the home page is cached for everyone, so it can't know the time (00 §4: ordering status is always live). The section's presence comes from the cached listing (today's date), and only the status line is read live in the browser, with its height kept while it loads. So nothing on the page jumps, the page works when the status call fails, and a night market still shows its shops in the morning with "Orders open today, 5 PM". If the founders want the section hidden outside the ordering window, it would need the live status before rendering, which means a layout shift or a client-only section.

### The market page: shops first, or every item

- **Compact header:** the date stamp (default size, was large), the name, schedule and venue, then the live status line in place of the full ordering banner. The "Shop online" eyebrow is gone.
- **Search:** "Search shops and items". It covers both views.
- **A sticky bar** that stays at the top while the list scrolls: a **Shops / Items** switch with counts ("Shops 9", "Items 31"), then the category chips. On phones it's one sideways row; from 760 px the chips wrap. On a short screen (under 600 px tall, a phone held sideways) it scrolls with the page instead, so it never covers most of the screen.
- **Shops view (default):** restaurant-list style cards. A large booth photo (2:1), the stall tag pinned on it, the shop's name, categories, item count, and "Buy at the booth" when the shop sells only food or doesn't take orders now. Shops without products come last with "No products listed yet. Find them at K-04." The product strips are gone from the cards.
- **Items view (`?view=items`):** every item in a two-column grid (auto-fill from 760 px): photo, name, price, the shop's name, and the "Sold out today" and "Buy at the booth" badges. Tapping an item opens it in its booth, as before.
- The view, the search and the category live in the address, like the event listing's filters, so links and Back keep them.

### The booth page

- The **booth photo is a cover** at the top (2:1 on phones). From 760 px it sits beside the name (3:2, 400 px wide), so it's never stretched past its 800 px photo.
- The booth number is a **stall tag** next to the categories.
- Without a booth photo, the page keeps the initials avatar beside the name.
- **Unchanged:** the ordering banner, the product grid, the product sheet, the basket bar and **Review order** (`ordering.e2e.ts` passes as it was).

## The Creavent twist

- **Stall tags:** booth numbers look like a small punched paper tag (a hole, mono digits), on the booth photo and on the booth page. That's how shoppers find a booth at the venue.
- **A live "Open now" status** with the last order time, from the same rules as the ordering banner.
- **The market frames the shops:** on the home page each rail sits under its market's cover, name and venue. Shops are always "at a market", never free-floating.
- **"Buy at the booth"** on food-only shops, so delivery versus the booth is clear before tapping.
- Not copied: foodpanda's and Grab's colors, layouts and names. The cards use Creavent's tokens, borders before shadows, and the existing chips and view switch.

## Data and API

No API change. Everything comes from data the pages already had:
- **Home:** the cached listing (already fetched) picks today's markets (`shopsToday` in `lib/listing.ts`), and the cached market data (`getMarket`, the same call the market page makes) gives their shops (`todaysMarkets` in `lib/shop-today.ts`). Shop today streams in after the listing, with a placeholder in its place, so a cold API (Render's free plan wakes in under a minute) delays it instead of dropping a market. A market whose data fails, or still hangs after a minute, is left out; the listing never fails or waits on it. Each market reads its live status once, for its status line and its booths' "Buy at the booth". Shop cards get only what they show (`shopSummary` in `lib/market.ts`), not the product lists.
- **The booth photo is the shop's avatar** (`vendor_profiles` has no separate booth photo; the demo seed uses booth photos as avatars). A shop without one shows its first product photo on its card. A shop whose avatar is a logo shows it cropped to 2:1 (proposed follow-up: a booth photo field, so a logo and a booth photo can both show).

## Motion

- Press feedback only: cards and links scale to 0.985 and the switch and chips to 0.97, 120 ms (brief §13).
- On devices that hover, a shop's photo zooms to 1.03 over 300 ms, like the event cards.
- No entrance animations: the new content is below the hero, and content below the fold doesn't animate (brief §13).
- Reduced motion: the global rule in `globals.css` leaves opacity changes only.

## Performance on slow phones

- Every shop and item photo is lazy, `decoding="async"`, in a box that keeps its aspect ratio while it loads. The booth cover on the booth page loads first (it's at the top).
- The photos are the stored 800 px WebP files. There is no `srcset` yet, because the API stores one size.
- The rail shows at most 12 shops. The status line's two lines (one from 760 px) are reserved while it loads.
- No new JavaScript dependency. Shop cards are small client components for the live "Buy at the booth".

## break-ui

Checked at `/dev/market` (dev only) with the views **market, items, booth, sheet, home** and the datasets **Demo data, Worst case, 80 vendors, One vendor, No products, Canceled**, at 320, 375, 768 and 1280 px. The worst case gained a shop with Thai, Japanese, Russian and Arabic text and emoji.

| Case | Result |
|---|---|
| 100-character market name on the home page | Wraps to four lines; the rail follows. Kept wrapping, because the name identifies the market |
| Two-slot booth label ("Entrance-Left-01, Entrance-Left-02") | The stall tag wraps between slots on a 200 px rail card, each slot whole |
| 60-character shop name | Two lines on cards (clamped), in full on the booth page |
| Long shop name on an item | One line with an ellipsis; the full name is in the link's name and on the booth |
| Missing or broken photos | The placeholder in the same box; no layout shift. A broken booth photo shows the placeholder cover on the booth page (kept, so the page doesn't jump) |
| Non-Latin names and emoji | Render and wrap correctly |
| 0 shops with products | No Shop today section |
| 1 shop, 1 item | "1 shop", "1 item" |
| 80 shops | 12 in the rail, then "See all 80 shops" |
| 112 items | A long two-column grid, lazy photos. No virtualization (proposed if a market ever lists over 500 items) |
| No horizontal page scroll | `scrollWidth` equals the viewport at 320 and 375 px |

## Screenshots

In the prototype repo's `docs/evidence/b3c/` (not brought into Creavent), phones at 375 px (2x):
- Before: `before-home-375.png`, `before-market-375.png`, `before-booth-375.png`
- After: `after-home-375.png`, `after-home-375-shop-today.png`, `after-market-375.png`, `after-market-items-375.png`, `after-market-375-sticky-chips.png`, `after-booth-375.png`
- Desktop: `after-market-1280.png`, `after-booth-1280.png`
- break-ui: `after-break-ui-worst-home-375.png`, `after-break-ui-one-shop-home-375.png`, `after-break-ui-worst-market-320.png`, `after-break-ui-worst-items-320.png`

## Not done (proposed)

- A rail of items available now on the home page. The Items view is one tap from Shop today.
- A booth photo field separate from the avatar.
- Responsive image sizes (`srcset`), once the API stores more than one size.
- Hiding Shop today outside the ordering window (see "Why runs today" above).
