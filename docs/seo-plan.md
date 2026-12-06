# SEO plan

**Status:** Draft, revised 2026-12-05. For review. Nothing here is built yet.

**Goal:** People who search for flea markets, bazaars, or pop-ups find Creavent. Vendors find markets to sell at and organizers find a tool to run their events (both first), and shoppers find markets to visit (second).

## 1. Decisions so far

| # | Decision |
|---|---|
| Audience | Vendors looking for markets to sell at and organizers looking for a tool to run their events come first, equally. Shoppers second (the event shop is still in development). |
| Scope | Davao City is the marketing scope, not the platform's scope. The platform is general, so people outside Davao can use it. Public pages never say or imply Creavent is for Davao City only. Davao relevance comes from event data and off-site work (section 6). |
| Language | English only. |
| Landing pages | `/flea-markets`, `/bazaars`, `/pop-ups`, `/this-weekend`, with no city in the address. No call for vendors page (calls for vendors stay signed-in only). Upcoming event cards come first, right under the heading. Headings and intros are place-neutral ("Flea markets", "Upcoming flea markets"), and event cards show each event's city. A page is `noindex` while it has no upcoming events. Seasonal and venue pages wait until there are enough events. City addresses such as `/davao/flea-markets` wait until Creavent adds more cities, and will need 301 redirects then (accepted). |
| Organizer and vendor pages | Add `/for-vendors` and `/for-organizers` now. Signed out, `/for-vendors` shows only how many markets are looking for vendors, no event details. |
| Past events | Stay indexed, marked as ended, with links to the organizer's upcoming events. |
| Vendor pages | In the sitemap, with structured data. Still no vendor directory or search. |
| Call for vendors | Visible only to signed-in vendors, as today (`/vendor/events` and the vendor view of the event page). No public view. Unannounced events can't rank, accepted to keep them private until the organizer announces. |
| Home page | Keep the current design, focused on shoppers. Only change: the title drops "in Davao" ("Markets, bazaars and pop-ups"), in the heading, the page title, the Open Graph title, and the meta description. The subline, the "Sell at these events" link, and the "Selling or running an event?" panel stay. |
| Brand line | "Creavent: find markets to sell at, manage your events, and shop local markets." |
| Event shop | Shop and booth pages are `noindex` until real payments go live. |
| What to expect | Built from data events already have. No new fields. |
| Analytics | Google Search Console only. No cookies, so no change to the privacy notice. |
| Accounts | A shared Google account on `hello@creavent.app` (section 8). |
| Business profile | Google Business Profile as a service-area business covering Davao City, address hidden, category "Event management company". |
| Copy | Claude drafts. The team corrects local details. |

## 2. Where things stand

- Home, event, organizer, and vendor pages set a title and Open Graph tags. Private pages and missing pages are `noindex`.
- Missing: `sitemap.xml`, `robots.txt`, `metadataBase` and canonical URLs, structured data (JSON-LD), a default share image, and Search Console.
- Listing filters are query parameters (`/?type=bazaar`), which search engines rank poorly.
- `open_to_vendors` events show "This event isn't public yet" to signed-out visitors. This stays: vendor searches ("flea market looking for vendors Davao") are met by `/for-vendors` and the landing pages instead. Unannounced events can't rank (accepted, to keep them private until the organizer announces).
- The listing API already filters by `type`, `city`, and `when=weekend`.

## 3. Searches we aim for

| Who | Searches | Page that should rank |
|---|---|---|
| Vendor | flea market vendor application Davao, bazaar looking for vendors Davao, how to join a flea market in Davao, booth rental Davao bazaar | `/for-vendors`, landing pages |
| Organizer | vendor management for bazaars, flea market organizer tool, manage vendor applications and booth payments | `/for-organizers` |
| Shopper | flea market Davao, bazaar Davao this weekend, Christmas bazaar Davao 2026, pop-up market Davao, night market Davao | Home, landing pages, event pages |
| Anyone | the name of an event, organizer, or vendor | Their Creavent page |

The Davao phrases are what we target, but event pages are what rank for them, because each event page carries its own city (section 6). Landing pages and the home page stay place-neutral.

## 4. Branches

All SEO work lives on the feature branch `feat/seo`, created from `staging`. Each of the four PRs is its own branch from `feat/seo`: `feat/seo-1-basics`, `feat/seo-2-landing-pages`, `feat/seo-3-home-and-role-pages`, `feat/seo-4-event-page` (suggested names). They merge into `feat/seo` in order, and each starts from the latest `feat/seo`. When all four are in, one PR merges `feat/seo` into `staging`, so the whole feature is checked together.

## 5. Work, in order

Each item is one branch from `feat/seo` and one PR into it (section 4), built test first (CLAUDE.md). UI work starts from the mockup (section 7).

### PR 1: Technical basics

No visible change except the share image. No mockup needed.

1. Set `metadataBase` from the site address, and a canonical URL on every public page. Filtered listing addresses point to the plain listing (or to a landing page once those exist).
2. Add `robots.txt` (`app/robots.ts`). Allow the public pages. Block `/vendor`, `/organizer`, `/admin`, `/account`, `/onboarding`, `/orders`, `/dev`, `/internal`, and the sign-in pages. Leave the shop crawlable, so search engines see its noindex. Point to the sitemap.
3. Add `sitemap.xml` (`app/sitemap.ts`). It covers the listing, static pages, and every public event, organizer, and vendor page, with the date it last changed. This needs a small public API endpoint that lists slugs and update dates.
4. Add structured data:
   - **Event** on event pages: name, start and end with the +08:00 offset, `eventStatus` (scheduled or canceled), `eventAttendanceMode` offline, `location` (venue, address, the event's own city and province, PH), image, description, and `organizer` (organizer or pop-up host, with its Creavent page). This is what puts markets in Google's event results.
   - **Organization** and **WebSite** on the home page, with the brand line and social links.
   - **Organization** on organizer and vendor pages, with `sameAs` set to their social links.
5. Better titles and descriptions. Event pages carry their own city, for example "Event name, Flea market in Davao City · Creavent". When the organizer leaves the description blank, build one from the date, venue, and number of vendors. Update the root description to the brand line.
6. Add a default Open Graph image (logo and brand line) for pages with no cover.
7. Make shop and booth pages `noindex` (decision on the event shop).
8. Run Lighthouse at phone width on the home and event pages, and fix anything that pushes Core Web Vitals out of "good".

Tests: metadata and JSON-LD output for a scheduled, multi-day, canceled, past, and pop-up event; sitemap content (hidden and draft events left out); robots rules.

### PR 2: Landing pages

Mockup screen 2.

1. Four pages: `/flea-markets`, `/bazaars`, `/pop-ups`, and `/this-weekend`. Headings and intros are place-neutral ("Flea markets", "Upcoming flea markets"), and the event cards show each event's city. The upcoming event cards come first, right under the heading (a one-line description is fine), from the listing API. The written intro (2 or 3 short paragraphs, people first: what it is, when markets usually run, what to bring) and links to the other three go at the bottom.
2. Hide a page from search (`noindex`) while it has no upcoming events, and show past events from that type with a note.
3. Add the pages to the sitemap, and point filtered listing canonicals at them.
4. Links to the landing pages:
   - A footer row on every public page, the home page included: Flea markets, Bazaars, Pop-ups, This weekend (and For vendors, For organizers once PR 3 adds them).
   - The event type tag ("Flea market", "Bazaar", "Pop-up") on event cards and on the event page links to its landing page.
   - The home page type chips stay filters. They work together with search, city, and date, so they don't link to the landing pages.

Tests: each page lists only its events, cards before the intro; the footer row and the type tag links; `noindex` when empty; the canonical URLs.

### PR 3: Home top, `/for-vendors`, `/for-organizers`

Mockup screens 1, 3, and 4.

1. Home: keep the current design. The title drops "in Davao" and becomes "Markets, bazaars and pop-ups" (heading, page title, and Open Graph title). The subline "See what's on and who's selling. Every organizer here is approved by Creavent." stays, and so do the "Sell at these events" link and the "Selling or running an event?" panel. No new hero line or buttons.
2. `/for-vendors`: find markets in one place instead of in Facebook groups, apply with one profile, pay for your slot, host your own pop-up, sell online during the market. FAQ. The open calls block has two views of the same page:
   - Signed out (visitors and Google): only a count, "3 markets are looking for vendors now. Sign up as a vendor to see them and apply." No event details.
   - Signed in as a vendor: the call for vendors cards (name, dates, venue, categories with spots left, applications close date, own status), linking to the vendor event page and `/vendor/events`.
   Like the event page, the cached public page is what Google sees, and a signed-in vendor's view replaces the block in the browser.
3. `/for-organizers`: take vendor applications, review documents, assign slots, track payments, get approved by Creavent, and share one link. FAQ. A contact line with `hello@creavent.app`.
4. FAQ structured data (shown as normal text on the page; Google rarely shows FAQ rich results now, but the questions match how people search).
5. Footer links to both pages.
6. Footer text: replace "Davao City, Philippines" with "Created by Troika, Inc." (decided 2026-12-06).
7. Home panel: "Sell at these events" and "Run an event on Creavent" link to `/for-vendors` and `/for-organizers` instead of sign-up (a signed-in vendor's "Sell at these events" still goes to `/vendor/events`).

Tests: the home title without "in Davao"; headings, buttons and their links, and the FAQ questions; `/for-vendors` signed out shows the count and no event details; `/for-vendors` signed in as a vendor shows the cards with their links.

### PR 4: Event page content

Mockup screen 6.

1. A "What to expect" section from existing data, placed inside the existing event page layout: categories of vendors and how many, opening hours per day, directions, whether the market has an online shop. Vendor entry (ingress) info stays private to vendors with a slot, so it isn't shown here (decided 2026-12-06).
2. The ended state is a variant of the same page: an ended banner ("This market has ended") and, in place, the organizer's next upcoming events (or the host's, for a pop-up), with a link to the matching landing page.

Tests: the section with full and with sparse data; the ended state with and without upcoming events.

## 6. Copy rules

- People first: answer what a person who searched wants to know (when, where, what's sold, how to join) before anything about Creavent.
- Use the words people search for ("flea market", "bazaar", "pop-up", "vendors", "booth") in headings and the first paragraph. No keyword stuffing.
- No em-dashes, per CLAUDE.md. No claims we can't back up, such as numbers of users.

### Place-neutral pages

Public page copy stays place-neutral: the home page, landing pages, `/for-vendors`, `/for-organizers`, titles, descriptions, and the Organization structured data. Davao relevance comes from the data and from off-site work:

- Each event's own city in its title, description, and Event JSON-LD location (for example "Event name, Flea market in Davao City").
- Event cards show the city.
- Google Business Profile with Davao City as the service area.
- Local links and outreach (section 8).

## 7. Mockups

A new section, "SEO and public pages", in the "Creavent UI Mockup (MVP)" artifact. Phone width (390 px) first, then desktop (1440 px). Existing screens stay as they are.

1. Home page top
2. `/flea-markets` (with the empty state)
3a. `/for-vendors`, signed out
3b. `/for-vendors`, signed in as a vendor
4. `/for-organizers`
5. Removed (the public call for vendors was dropped)
6. The event page, merged: "What to expect" and the ended state

## 8. Outside the site (done by the team)

1. **Shared account.** In Cloudflare Email Routing, create `hello@creavent.app` and forward it to both founders. Create a Google account with "Use my current email address instead", using `hello@creavent.app` (no Gmail address is created).
2. **Search Console.** Add creavent.app as a domain property and verify it with the DNS TXT record in Cloudflare. Add both founders' own Google accounts as owners. Submit `https://creavent.app/sitemap.xml` once PR 1 is live on `main`.
3. **Bing Webmaster Tools.** Import the site from Search Console.
4. **Google Business Profile.** Service-area business, Davao City, address hidden, category "Event management company", the brand line, the website, and photos from real markets.
5. **Links.** Ask organizers and vendors to put their Creavent page in their Facebook and Instagram bios and in posts about their events. List Creavent with Davao lifestyle pages, mall event pages, and the city tourism office's event listings. Every event shared in Facebook groups links to its Creavent page.

## 9. Measuring

From Search Console, monthly:

- Pages indexed, against pages in the sitemap.
- Clicks and impressions for the searches in section 3.
- Events that appear in Google's event results (the Search Console "Events" report).
- Problems with structured data or Core Web Vitals.

Record a baseline the week PR 1 goes live.

## 10. Open decisions

1. **Order.** Decided 2026-12-05: PR 1, then PRs 2 to 4, one at a time.
2. **Where this fits** in `docs/development-plan.md`: inside Phase 7 (launch readiness), or as its own phase.

### Decided 2026-12-06

- **Pricing FAQ copy** for vendors and organizers: "Creavent is free for founding users." A revenue model comes later. Vendors still pay organizers for their slot, outside Creavent.
- **"Sell online during the market"** keeps a "Coming soon" badge until real payments go live. The focus now is event listing and management for organizers, and applications for vendors. Announced events stay visible to everyone.
- **Flea market intro** uses general wording: "Most run on weekends, from late afternoon into the night. Bring cash and e-wallets (GCash or Maya), a tote bag, and time to look around."
- **Vendor entry (ingress) info** stays private to vendors with a slot, so "What to expect" leaves it out (PR 4).
- **Footer text** "Davao City, Philippines" is replaced with "Created by Troika, Inc." in PR 3.
