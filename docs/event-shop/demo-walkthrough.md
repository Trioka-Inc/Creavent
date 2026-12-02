# Demo day walkthrough (B7, delivery updated for B8)

A scripted run through every state of the prototype, for the founders. It takes about 30 minutes. Each step says what to do and what you should see. The last step reads what you just did back on the counts page (H1 to H5, `00-overview.md` §1, and H6, `05-multi-booth-basket.md` §1).

Payments are Maya's sandbox, and deliveries book themselves with the test courier, an invented rider that moves a step about every minute (`03-payments-and-delivery.md` §3.8). Only a delivery the courier hands to staff is typed in by hand. No real money moves, and nobody books a real Maxim ride.

## Before you start

1. **Seed within 6 days of the demo.** The demo market, Kalachuchi Weekday Market, takes orders from 6 AM to 10:30 PM Manila for 7 days from the last seed. To move it, run the seed again (`pnpm db:seed`, `README.md`).
2. **Check the API** before you start: open `<web URL>/api/health` and wait for `{"status":"ok"}`.
3. **The accounts** are the seeded `*@creavent.test` ones. Their password is the demo database's seed password: `DEMO_SEED_PASSWORD` in the git-ignored `.env.deploy` at the repo root. Ask Glenn for it. Never write it into a doc, a chat or a slide.
4. **Three phones** (or three browser profiles, not tabs of one): the shopper, the vendor and staff. Sign in once on each. The API takes 5 sign-ins from one network address and resets the count only after 5 minutes with no sign-in from it, so a 6th is refused even when the first was long ago (the login page then says to wait 5 minutes). On shared Wi-Fi, sign in one phone at a time and don't sign out between steps.

| Phone | Account | Who |
|---|---|---|
| Shopper | `consumer@creavent.test` | Rina Villanueva, with a phone and a Home and an Office address in Davao City |
| Vendor | `vendor@creavent.test` | Lola's Ukay, booth at the demo market, takes orders |
| Staff | `admin@creavent.test` | Creavent staff (admin) |

On the vendor phone, open **Orders** and tap **Turn on sound**, then keep the page open with the screen on.

## 1. Browse (H1)

On the shopper phone, before signing in (or in a private window): open `<web URL>/events/kalachuchi-weekday-market/shop`.
- You see the shops as cards, with **Open now** and the starting delivery fee. Tap **Items** for every product in one grid.
- Open **Lola's Ukay**, then tap **Denim jacket**: the product sheet slides up with its photo and price.
- Open **Kape Dabaw**: its products say **Buy at the booth** (food can't be ordered).

Each market page opened and each product sheet opened adds one to today's counts (step 8).

## 2. Order, then accept

1. Shopper (signed in): at Lola's Ukay, open **Denim jacket**, tap **Add to basket**, then **Review order**. The checkout shows the delivery fee with its distance.
2. Tap **Place order**. The order page waits for the vendor, with a 5-minute countdown.
3. Vendor: a full-screen **New order** alert arrives with a sound. Tap **Accept**. A confirmation shows with a 10-second **Undo**; let it pass.
4. Shopper: the order page now says to pay, with a 10-minute countdown and the test-mode notice.

## 2b. One basket across booths (H6)

One basket holds items from any booth at the market, and one rider collects from each booth (`05-multi-booth-basket.md`).
1. Shopper: add **Denim jacket** at Lola's Ukay, then go back to the market and add an item at **Paper Bayani** and one at **Kalye Kicks**. The basket bar says "3 items from 3 booths". Tap **Review order**: the checkout groups the items by booth, with one delivery fee.
2. Tap **Place order**. The order page says **Waiting for 3 booths**, with one countdown and each booth's answer.
3. Vendor (Lola's Ukay): accept. The card says the buyer ordered from 3 booths and can pay once all have answered. Nobody answers for the other two.
4. After 5 minutes the shopper's page says **1 of 3 booths accepted**, the two others struck through with **Didn't answer in time**, and **Pay** for Lola's Ukay's part plus one delivery fee.
5. The seed also has a basket ready to pay: Lola's Ukay and Paper Bayani accepted, Habi Mindanao declined. It is in the shopper's **Orders**.

## 3. Decline and expire

Start the expiry first, since it takes 5 minutes.
1. **Expire:** the shopper orders from **Kalye Kicks** (nobody is signed in as that vendor). Leave it. After 5 minutes the order page says the shop didn't answer in time.
2. **Decline:** after the first order is paid (step 4), the shopper orders from Lola's Ukay again. Vendor: tap **Decline**, pick **Out of stock**. The shopper sees the order declined, with the reason.

## 4. Pay with Maya's sandbox

1. Shopper: on the accepted order, tap **Pay ₱...**. Maya's sandbox checkout opens.
2. Pay by card with Maya's public sandbox test card: Mastercard `5123 4567 8901 2346`, expiry `12/2030`, CVV `111` (`03-payments-and-delivery.md` §2.6). Never scan a QR code with a real banking app, and don't use Google Pay with a real card.
3. Back on the order page: **Paid. We're booking a rider.**

## 5. The delivery books itself, to delivered

Nobody at Creavent touches this one. It takes 3 to 4 minutes, so go on to step 6 and come back.
1. Shopper: the paid order says **Paid. We're booking a rider.** The test courier booked it the moment the payment was confirmed.
2. About a minute later (the page refreshes itself every 10 seconds): **Your rider: Test Rider · TEST 001**, with **Call rider**. The number rings no one. The vendor's order says **Rider coming: Test Rider · TEST 001. Hand the order to this rider.**
3. A minute later: **On the way to you**. A minute after that: **Delivered at** the time. The order is completed, and both sides got the emails.
4. Staff, meanwhile: **Deliveries**, **In progress** shows it with its status and the **Test courier** tag. Its page says the courier moves it on its own; there is nothing to tap. **Needs staff** stays empty.

The courier moves one step a minute, so a step can now and then land together with the next one; the page then skips that state (the log keeps both).

## 6. The courier finds no rider: staff book it by hand, then close one as failed

The test courier finds no rider when the delivery address's notes say so.
1. Shopper: **Account**, the **Office** address, **Notes for the rider**: type `no rider`, and save.
2. Order from Lola's Ukay again; at checkout, tap **Change** under **Deliver to** and pick **Office**. Then pay (steps 2 and 4). The shopper still sees **Paid. We're booking a rider.**: nothing about staff.
3. Staff: within seconds the order is in **Needs staff**, marked **Test courier**, with **The test courier found no rider.** Staff also get the email "Book a delivery". Open it, and tap **Book it by hand instead**.
4. It opens as a new delivery marked **Maxim, by staff**, with the numbered copy blocks (pickup, drop-off, recipient phone, driver note) that staff paste into the Maxim app. **Don't book in Maxim during the demo.** Type a made-up reference such as `MX-DEMO-1` and a fare such as `82.50`, then **Save booking**.
5. Type a rider (`Juan D.`, `900 000 0009`, plate `ABC 1234`) and **Save rider**. The shopper sees the rider card; the vendor sees the rider coming.
6. **Mark picked up**, then **Mark delivered**. The shopper's order ends delivered.
7. **Close as failed:** order with the Office address once more and pay. Staff open it from **Needs staff**, tap **Close as failed** and pick **No rider found**. The delivery and the order end failed; the shopper sees **Not delivered**.
8. Shopper: clear the Office address's notes again, so later orders book themselves.

## 7. Slot price privacy (H5)

Lanang Holiday Flea keeps slot prices for approved vendors only.
1. Sign in as `vendor2@creavent.test` (Tahi-Tahi PH, applied but not approved) and open the event from **Browse events**: every price reads **Price shared after approval**.
2. Sign in as `vendor4@creavent.test` (Paper Bayani, approved): the prices show, also as the **Slot prices** list on their Lanang Holiday Flea application.
3. As `organizer@creavent.test`, the event's setup, **Slots** tab, shows the **Who sees slot prices** choice.

These are extra sign-ins: mind the 5 in 5 minutes.

## 8. Counts

Staff: open **Counts** (in the admin menu, next to Deliveries), and pick **Kalachuchi Weekday Market** under **Event**.
- **H1:** the market page visits and product views from step 1 (and every other open today).
- **H2:** orders and paid orders per shop, and the average paid order (goods only).
- **H3:** the share accepted, the median time to answer, and the share that expired, out of the orders answered or expired.
- **H4:** **Booked without staff** counts step 5's delivery (the test courier booked it) and not step 6's (staff booked it by hand after the courier handed it over). Then the median time from payment to a rider, and the share failed (step 6's failure against the delivered ones).
- **H5:** the share of organizer events with slot prices for approved vendors only (all events, whatever the filter).
- **H6:** the share of orders with 2 or more booths, and the average booths per order, for all orders and for the paid ones (step 2b and the seed's basket).
- **Delivery fee against the fare:** each delivered order, its fee against the fare by distance: step 5's simulated fare (the formula fee before it is rounded up, so a little under the fee) and step 6's `82.50`. A plus is what Troika paid on top.

The seed's own orders (one in each state) are in the counts too. Exactly what each number counts is in `01-data-and-api.md` §5.10.
