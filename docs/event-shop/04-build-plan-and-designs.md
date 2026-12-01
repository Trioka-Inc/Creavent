# Creavent prototype: build plan and designs

**Status:** draft, waiting for founder review together with 00 to 03.

Last updated: 2026-11-29

## 1. Order of work

1. **Spec:** `00` to `04` in this folder. The build is approved (Glenn, 2026-11-29, 00 §2), and the open questions in §5 that Glenn didn't answer use their proposed answers until a founder changes them.
2. **Build:** phases B0 to B7 below, one at a time, each ending in a milestone a person can try. There is no separate mockup pass: each phase designs its own screens in code, from the list in `02-flows-and-pages.md` (section "Screens to design"), as part of its pull request. See §3.

## 2. Build phases

Each phase follows `docs/development-plan.md` §4 (one feature at a time through every layer, tests first) and the definition of done in §5. Each phase gets a GitHub issue with its acceptance criteria (copied from `02`), a branch `feat/proto-<n>-<name>`, and one pull request. "Works" means on a local run from `main` until the team decides to deploy (development-plan §6).

| Phase | Features | Milestone (what a person can do at the end) | Depends on |
|---|---|---|---|
| **B0** Setup | Repo, CI attribution check, PR template, STATUS (PR #1). **Seed cleanup:** replace real Davao venues and realistic-looking emails in the seed and test fixtures with clearly invented ones | CI is green on `main`, and the seed holds no real venue or real-looking email | Nothing |
| **B1** Slot price privacy | F1 | On an `approved_vendors` event, someone who holds the vendor role without an approved application sees no price anywhere: pages, API responses, apply form. An approved vendor, the organizer and admins still see prices | B0 |
| **B2** Products | F2 | A vendor adds three products with photos, prices and categories, reorders them, and marks one "sold out today". They show on the vendor's public page | B0 |
| **B3** The market online | F3, F4, the venue pin in event setup (00 §4) | A signed-out visitor opens a market's online page and browses vendors and products (food is shown but marked as not orderable). A new user signs up, adds a phone and a delivery address with a map pin | B2 |
| **B4** Ordering | F5, F8 | During market hours, a consumer places an order from one booth. The vendor's inbox alerts them, and they accept or decline with a reason. Unanswered orders expire at `accept_by`. Orders outside the window or for excluded categories are refused | B3 |
| **B5** Payment (test mode) | F6, F10 | After acceptance, the consumer pays in Maya Checkout's sandbox (decided 2026-11-29, 00 §2). Asking Maya (and the webhook, when one arrives) marks the order paid, and the commission is recorded. A failed payment can be tried again until `pay_by`. Unpaid orders expire at `pay_by`. The API refuses to start unless payments use Maya's sandbox | B4 |
| **B6** Delivery | F7, F9 | A paid order becomes a delivery. With `staff_maxim`, staff see it in the console, book it in Maxim, and enter the booking reference and rider. The consumer sees each status. With `grabexpress`, the sandbox quotes, books and updates by webhook. A failed delivery goes to `needs_staff` | B5 |
| **B7** Demo day | Seed and metrics | A seeded "market day" shows every state end to end. A simple admin counts page shows H1 to H5 (`00-overview.md` §1), and compares the delivery fee charged with the actual fare (`deliveries.fare_amount`) by distance, so the fee config can be calibrated (00 §4, Delivery fee). H1 needs a small daily view counter for market pages and product views, since nothing records visits today. The founders run a scripted walkthrough | B6 |

**Not in these phases:**
- `maxim_business` (reserved until Maxim answers)
- `maxim_web` (on hold)
- live payments and payouts
- deployment

## 3. Designs

**How:** the UI is designed in code during each build phase, with no separate mockup pass (Glenn, 2026-11-29, 00 §2). Each screen and state listed in `02` ("Screens to design") is built phone and tablet first and fully responsive, on Creavent's existing design system so it looks like the same product:
- tokens and components from `docs/design-brief.md`
- the date stamp
- ember used sparingly
- Geist
- the status badge tones

**When:** in the phase that builds the screen (§2), inside its pull request.

**Skills to use** (Glenn, 2026-11-29). Each is invoked before the work it covers, and `break-ui` is required on every screen:

| Skill | Used for |
|---|---|
| `ui-ux-pro-max:ui-ux-pro-max` | UX guidelines, accessibility (WCAG 2.1 AA), interaction and touch rules, for every screen |
| `ui-ux-pro-max:design-system` | Mapping the new components onto Creavent's tokens (`apps/web/src/styles/tokens.css`), without new colours or type |
| `ui-ux-pro-max:ui-styling` | shadcn/ui and Tailwind patterns, matching what the repo already uses |
| `emil-design-eng` | Polish and component decisions: basket, order cards, timers, rider card, staff console |
| `animate`, `find-animation-opportunities` | The motion table in `02` §3, and nothing beyond it |
| `apple-design` | Sheets and gestures on phones (the basket and the decline sheet) |
| `break-ui` | Required on every screen: worst-case data such as long shop names, many items, ₱100,000 totals, empty states |
| `review-animations` | Reviewing motion before any UI pull request is merged (build phases B2 to B6) |

Emil Kowalski's skills are already in this repo (`.agents/skills`, pinned in `skills-lock.json`). The UI UX Pro Max skills are installed for Claude Code at user level.

**What each UI pull request shows:**
- Phone screenshots (375 px) of each new or changed screen, plus tablet and desktop where the layout changes.
- Every state from `02` §6 for those screens: empty, loading, error, each order and delivery status, and timers running out.
- The `break-ui` worst-case view of each screen and what it found and fixed.
- Where a screen has a real choice to make (for example, how the market's online page lists vendors and products), the option picked and why, so a founder can ask for another.

**As screens land:** a short addendum to the design brief for the new components (product card, basket, order timer, the vendor's full-screen alert and confirmation, decline reasons, delivery status and rider card, staff delivery console), written in the phase that first builds each one.

## 4. What the founders must do outside the repo

These don't block the prototype. They block a real pilot (Troika OPEN-ITEMS CR-12, CR-3, CR-6):
- Ask Maxim about its business delivery service and MaximMerchant in Davao. Ask Grab for GrabExpress production access for Davao City.
- Get legal advice before real money or real personal data: BSP, Internet Transactions Act, BIR RR 16-2023, Data Privacy Act.
- Settle the legal entity and the domain.

## 5. Open questions for the founders

This table holds every open question from `01` to `04`. `01` §12.2, `02` §7.2 and `03` §11 point here. "Detail" names the file and section that explain each one. "Answer" says where each stands: a question Glenn didn't answer uses its proposed answer until a founder changes it (00 §2, 2026-11-29). Questions marked "pending the lawyer" go on the lawyer list with Q16a, Q29 and Q30.

| # | Question | Proposed | Detail | Answer |
|---|---|---|---|---|
| Q1 | Revenue: what % of an order, and is anything else charged (Troika CR-10)? | 10% of the goods subtotal in the prototype, held in config | 00 §2, §4 (`ORDER_COMMISSION_RATE`) | Proposed answer applies |
| Q2 | Default slot price visibility for new events (CR-11) | `approved_vendors` | 00 §2, §4; 01 §2.3; 02 P1 | Proposed answer applies |
| Q3 | Time limits: vendor answer time, consumer payment time, ordering cutoff before closing | 10, 15 and 60 minutes | 00 §4 (config); 01 §8 | Answered: vendor 5 minutes (Glenn, 2026-11-29); consumer 10 minutes plus one 5-minute extension offered in the final minute (research 2026-11-29, 00 §4 payment window); cutoff 60 minutes |
| Q4 | Who pays the delivery fee | The consumer, shown before ordering | 00 §4 (money in an order); 02 P5 | Proposed answer applies |
| Q5 | Delivery area: Davao City only, or Samal too? | Davao City only for the prototype | 00 §4 (`DELIVERY_AREA_CITIES`); 03 §7.2 | Answered (Glenn, 2026-11-29): Davao City only |
| Q6 | Delivery fee values (base fee, base km, per km, road factor, minimum, maximum distance) | Set from the fare research, then calibrated against real Maxim fares | 00 §4 (Delivery fee, config); 01 §5.8, §8; 03 §4.3, §9 | Answered (Glenn, 2026-11-29): values set (00 §4: ₱50 for the first 2 km, ₱7 per km after, road factor 1.4, minimum ₱50, at most 15 road km, rounded up to ₱5). Calibrate with staff's Maxim quotes before a pilot |
| Q7 | The vendor's phone tab bar fits five items. Adding Orders pushes out Pop-ups, which reverses an existing Creavent acceptance criterion (`docs/user-flows.md:491`). Acceptable, or should the bar get a sixth item or a "More" menu? | Orders in the tab bar. Pop-ups (and Products) reachable from the dashboard and Profile | 02 §3.4 | Proposed answer applies |
| Q8 | Should the payment deadline and "paid to" in an event's summary be hidden along with slot prices? | Kept visible: they aren't prices | 01 §4.1 | Proposed answer applies |
| Q9 | Limits: products per vendor, photos per product, quantity per line, lines per order, orders per consumer per hour, addresses per user. And how is an abusive consumer stopped, since they have no role to suspend? | 100, 4, 20, 20, 10 and 10, plus one waiting order per booth. Staff handle abuse by hand | 01 §2.4 to §2.8, §5.4; 02 P5 | Proposed answer applies |
| Q10 | Does the vendor see the rider's phone, and does the consumer? | Yes to both, for the handover | 01 §5.4, §5.5; 02 P6, P8 | Proposed answer applies |
| Q11 | Which consumer details does the vendor see? | The recipient's first name, and the drop-off barangay and city. Never the full address or a phone number | 01 §5.5, §9.2; 02 P6 | Answered (Glenn, 2026-11-29): the first name, barangay, city and mobile number, for problems with the order. Never the full address |
| Q12 | How many booking attempts before a delivery goes to staff, and how long without an update counts as stuck? | 3 attempts; 10 minutes for a `pending` or `booking` delivery | 01 §6; 03 §3.4 | Proposed answer applies |
| Q13 | Should a vendor's products at a market be limited to the categories the organizer accepted for them there? | No: one of the vendor's own categories is enough, and all their listed products show | 01 §2.4; 02 P2, §7.1 item 10 | Proposed answer applies |
| Q14 | Is the 2-minute payment grace right for Maya's confirmation delays? | 2 minutes, checked in the sandbox | 01 §6; 03 §2.4.6, §10.6 | Proposed answer applies |
| Q15 | Should admins see a consumer's drop-off without an audit row, given the Data Privacy Act work (`docs/architecture.md:242`)? | No audit row: staff need it to book | 01 §9.2 | Proposed answer applies |
| Q16 | Which map provider and place search for the address pin (cost, terms, Davao coverage)? | A draggable map pin with "Use my location" and a search box. No provider named yet | 00 §4 (addresses); 01 §2.6, §5.3, §8; 02 P4 | Answered (research 2026-11-29, 00 §4): Google Maps JavaScript API with Place Autocomplete (New), session tokens, location field only, limited to Davao City; the consumer always confirms or drags the pin; barangay from offline PSGC boundaries; Plus Code computed locally. Fallback: MapLibre with LocationIQ or Stadia |
| Q16a | Lawyer list: Google's terms limit storing Google-derived coordinates to 30 days. Does a pin the consumer drags or confirms on a Google map count as Google content? It matters for saved addresses | Saved addresses keep their pins (01 §9.3) until the lawyer answers; the fallback (MapLibre with LocationIQ or Stadia) avoids the question | 00 §4 (addresses); 01 §2.6 | Pending the lawyer |
| Q17 | Must the checkout's privacy notice (the consent line before 2026-11-29) name the courier (Maxim, GrabExpress), and are the draft notice, vendor line and Vendor Terms line right? A legal question (research §5.6: a lawyer on the Data Privacy Act) | A generic "the courier that delivers this order", with the privacy notice naming them | 00 §4 (privacy notices); 01 §5.4, §5.5; 02 P2, P5 | Research done, pending the lawyer: the basis is contract (DPA §12(b)), so a privacy notice, no check box. Draft wording in 02 P5 and P2 |
| Q18 | How long are orders, addresses and phone numbers kept? Research §1.5 says there's no retention rule for them yet | Order snapshots, payment rows and delivery logs: 90 days after the event. Addresses: until the user deletes them. A placeholder until the legal review | 01 §9.3; 02 P4 | Research done, pending the lawyer: the retention table in 00 §4 (5-year financial records; phones and pins 30 days after delivery; names and barangay 2 years; rider details 30 days; payment payloads stripped at 90 days; deleted addresses at once; closed accounts within 30 days) |
| Q19 | Who is on staff duty during market hours, and what happens when nobody is? | Deliveries wait in Needs staff, and H4 measures it | 02 P9 | Proposed answer applies |
| Q20 | Should the order page tell the consumer that Maxim may text them about the rider? | Not shown, since the courier isn't named | 02 P8 | Proposed answer applies |
| Q21 | Does the vendor accept in one tap, or with a confirm step? | One tap, for speed at the booth | 02 P6 | Answered (Glenn, 2026-11-29): one tap, then a full-screen confirmation with a 10-second Undo |
| Q22 | Should the vendor confirm the handover with a "Handed to rider" button that moves the delivery to `picked_up`? 00 §4 gives that step to staff (`staff_maxim`) and the courier (`grabexpress`) | Not in the prototype: staff or the courier mark the pickup | 02 P6 | Proposed answer applies |
| Q23 | Should the system also cancel `placed` and `accepted` orders when the vendor's slot assignment ends mid-market (released or removed)? 00 §4 names only hidden or canceled events and suspended vendor roles | Yes, the same as a suspended vendor role | 02 P10 (case 12); 01 §3.2 | Proposed answer applies |
| Q24 | What do staff enter as the `staff_maxim` booking reference when the Maxim app shows no order number? 00 §4 requires one for `booked` | The reference the Maxim app shows for the trip. The first test booking settles it | 03 §4.1, §4.3 | Proposed answer applies |
| Q25 | Should the decline reasons "Out of stock" (`out_of_stock`) and "Just sold at the booth" (`sold_at_booth`) merge into one "Sold out"? They mean nearly the same to a busy vendor, and four choices are quicker than five. It changes 00 §4's `order_decline_reason` | Merge, unless H3 needs to tell the two apart. Until decided, both stay | 02 §4.3, P6; 01 §2.2 | Proposed answer applies |
| Q26 | Vendor alert timings: is a 10-second Accept undo right (the accept is held in the browser, so the consumer's "Accepted" email and pay window start 10 seconds later), and should the new-order chime repeat every 30 seconds while an order waits? | 10 seconds and 30 seconds. Accept stays one tap (Q21), with the undo instead of a confirm | 02 P6; 01 §5.5; 03 §8.1 | Answered (Glenn, 2026-11-29): 10-second Undo on the full-screen confirmation. The 30-second chime repeat keeps its proposed answer |
| Q27 | In what order does Maxim's booking form ask for the pickup, the drop-off, the recipient's phone and the comment, and what phone format does it accept? The console's numbered copy blocks follow it. Also (00 §4, staff handoff): does Maxim's search take coordinates or a Plus Code, how long can the comment be, are links tappable for the driver, and how far does the pin snap? | 1 Pickup, 2 Drop-off, 3 Recipient phone, 4 Driver note, with phone numbers copied as digits only ("09000000001"). The first test booking settles it, with Q24 | 02 P9; 03 §4.2 | Open: one test booking settles it. The proposed answer applies until then |
| Q28 | Who checks three phone behaviours the alerts and the signup path depend on, and on which phones? (1) On iPhone, the silent switch is expected to mute sounds made by web pages. (2) iPhones are expected not to vibrate for web pages. (3) Gmail on iPhone is expected to open links in its own browser, which doesn't share the basket. All three are marked "to verify on real phones" in the spec | The team tests during B4 on one iPhone and one mid-range Android, and records the results in the phase PR | 02 §1.1, P6; 03 §8.1 | Proposed answer applies |
| Q29 | Lawyer list, before a pilot (00 §4): the Internet Transactions Act's e-marketplace rules ask platforms to collect a vendor's photo ID and keep a merchant list. Must Creavent do this, and does holding IDs (sensitive personal information) make NPC registration mandatory? | Nothing collected in the prototype, which runs on seed and test data | 00 §4 (before a pilot) | Pending the lawyer |
| Q30 | Lawyer list, before a pilot (00 §4): data breaches are reported to the NPC within 72 hours. Who reports, and what is the procedure? | A written breach procedure before a pilot, with the retention schedule (Q18) | 00 §4 (before a pilot, retention) | Pending the lawyer |
