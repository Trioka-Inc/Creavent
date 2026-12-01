# B8: automatic delivery booking with a test courier

> The screenshots this note shows stayed in the prototype repo (`Trioka-Inc/creavent-prototype`, branch `feat/automatic-booking`, `docs/prototype/designs/b8/`).

**Founder review: awaiting founder approval.** Built before review, because a founder chose this direction (Glenn, 2026-12-01: "Yes, with a test courier").

Last updated: 2026-12-01

## Why

The handbook's delivery step read "Goes to Creavent staff, who book a Maxim ride by hand". Glenn: that "isnt true in terms of the expected output this should be automated ... so the pipeline is seamless".

**Goal:** a paid order books its delivery and reaches Delivered with nobody at Creavent touching it. Staff handle only what needs a person. No courier with an API is open to us in Davao yet, so a **test courier** plays the courier's part (`03-payments-and-delivery.md` §3.8), through the pipeline a real courier will use later.

## What changed on screen

Only staff screens change. The shopper's and vendor's pages already showed every delivery state, and read the same for an automatic delivery: no provider name, no "staff", no booking reference.

### Shopper (`/orders/[id]`): unchanged

- Paid: "Paid. We're booking a rider." The test courier has already booked it.
- About a minute later: "Your rider: Test Rider · TEST 001", with **Call rider** (`+63 900 000 0009`, a number in the seed's pattern that rings no one). Then "On the way to you", then "Delivered at 7:48 PM".
- When the courier finds no rider, the shopper still sees "Paid. We're booking a rider." while staff book it by hand (02 P8 edge case).

| Paid, booking | Rider assigned | The courier found no rider |
|---|---|---|
| ![Shopper, paid](b8/after-shopper-paid.png) | ![Shopper, rider](b8/after-shopper-rider.png) | ![Shopper, fallback](b8/after-shopper-fallback.png) |

### Vendor (`/vendor/orders/[id]`): unchanged

"Paid, get it ready", then "Rider coming: Test Rider · TEST 001. Hand the order to this rider."

| Paid | Rider coming |
|---|---|
| ![Vendor, paid](b8/after-vendor-paid.png) | ![Vendor, rider](b8/after-vendor-rider.png) |

### Staff console (`/admin/deliveries`)

- **Needs staff stays empty** for an automatic delivery. Before, every paid order waited there.
- **In progress** shows it with its status, the rider and a new provider tag, **Test courier**.
- A delivery the courier hands over (no rider found, three failed tries, an interrupted booking) joins **Needs staff** with the **courier's reason** on its card, not "Sent back: ...".

| Before: every paid order waits for staff | After: Needs staff is empty | After: In progress |
|---|---|---|
| ![Before, Needs staff](b8/before-staff-needs-staff.png) | ![After, Needs staff empty](b8/after-staff-needs-staff-empty.png) | ![After, In progress](b8/after-staff-in-progress.png) |

### Staff delivery page (`/admin/deliveries/[id]`), a courier's delivery

- **While the courier has it:** no copy blocks and no staff steps. One line: "The test courier books and moves this delivery on its own. Nothing to do unless it comes back to Needs staff." The booking card says **Courier reference** (`TEST-ORD-0042-...`) and the fare (simulated: the formula fee before rounding).
- **When it needs staff:** the courier's reason as the warning, then **Book it by hand instead** as the one primary button, and **Close as failed** apart from it, as before. Book it by hand instead ends the courier's delivery as canceled and opens the new **Maxim, by staff** delivery with its numbered copy blocks, where the B6 steps apply unchanged. No one is emailed.
- Once the rider has picked it up, Book it by hand instead isn't offered: "The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive."
- A courier's delivery that was booked by hand instead reads "Canceled, to book it by hand instead. The new delivery is in Deliveries."

| On its way | Needs staff: the courier's reason | Book it by hand instead | The new Maxim delivery |
|---|---|---|---|
| ![Courier delivery](b8/after-staff-courier-rider.png) | ![Needs staff, courier](b8/after-staff-needs-staff-courier.png) | ![Book it by hand](b8/after-staff-book-by-hand.png) | ![Rebooked](b8/after-staff-rebooked.png) |

### Counts (`/admin/counts`), H4

"Booked without staff" now counts test courier bookings. The note under it, shown when the share is 0, now reads "Deliveries staff book in the Maxim app, and those the courier hands to staff, don't count as booked without staff." (It said every delivery was booked by staff for now.)

## Not changed

- The shopper's progress steps stay Placed, Accepted, Paid, Rider assigned, On the way, Delivered: "Booked" has no step of its own, as before.
- No dev-harness (`/dev/deliveries`) state for a courier's delivery yet.
- No Resume, claims or sound on the console (deferred, as in B6).

## Screenshots

375 × 812, device scale 2, en-PH, Asia/Manila, on a local run on 2026-12-01 with the seed data, the fake Maya of `e2e/fake-maya.ts` and the test courier at 90-second steps. "Before" is `DELIVERY_PROVIDER=staff_maxim` (the behaviour before this change).
