# Creavent MVP User Flows

**Status:** First draft. Kept simple on purpose: the main path for each task, plus the edge cases ordinary users are likely to hit. The rules behind each step are in the [Feature specification](feature-specification.md). If this file and the spec disagree, the spec wins.

**Event shop:** its flows (P1 to P10: slot price privacy, products, addresses, browsing a market, ordering, paying, delivery) are in [Event shop flows and pages](event-shop/02-flows-and-pages.md).

Last updated: 2026-11-17

Acceptance criteria are written per flow as each phase is built. Flows 1, 2, and the approval part of 11 have them (Phase 1), flow 3 and the finding part of flow 4 (Phase 2), and flows 4 to 9 as Phase 3 is built. Flow 12 and the pop-up parts of flows 10 and 11 have them for Phase 6, written before it is built. Each criterion has a test in `apps/api/test/integration` or next to the screen in `apps/web/src`.

## How to read this

- Each flow lists the main steps in order.
- **Edge cases** say what the user sees and what happens. "Spec §X" points to the rule.
- Edge cases marked **(screen)** are wording or screen behavior only, with no new rule.

## Flow overview

| # | Flow | Who |
|---|---|---|
| 1 | Sign up and onboarding | Vendors and organizers |
| 2 | Get approved as an organizer | Organizer |
| 3 | Create an event and open it to vendors | Organizer |
| 4 | Find an event and apply | Vendor |
| 5 | Review applications | Organizer |
| 6 | Assign a slot | Organizer, vendor |
| 7 | Pay and confirm payment | Vendor, organizer |
| 8 | Announce the event | Organizer |
| 9 | Release, remove, change, or cancel | Vendor, organizer |
| 10 | Discover events and vendors | Attendee |
| 11 | Approve organizers and hosts, handle reports, suspend | Admin |
| 12 | Host a pop-up | Vendor |

The full path to a confirmed spot: **1 → 2 → 3 → 4 → 5 → 6 → 7 → 8.** Vendors skip flow 2.

The path to a public pop-up: **1 → 12 → 10.** No organizer is involved.

---

## 1. Sign up and onboarding

**Sign up**
1. On `/signup`, the user first picks "I'm signing up to: **Sell at events** (vendor account) or **Run events** (organizer account)". On `/login`, the **Create a vendor account** and **Create an organizer account** links lead here with the same choice.
2. The user signs up with Google, or with their full name, email, and a password. They accept the terms and privacy notice and confirm "I'm 18 or older". Then they verify their email from the link sent to their inbox.
3. The choice in step 1 only pre-selects the role in onboarding. No role exists until onboarding step 1.

**Onboarding (spec §1.1).** It starts after the email is confirmed. Every step shows "Step N of 4", and progress is saved. The user can tap **Finish later** and continue from the same step.

*Both roles:* step 1 is **"How will you use Creavent?"** (vendor, organizer, or both), pre-selected from signup.

*Vendor (4 steps)*
1. Role.
2. Shop: shop name (required), product categories (pick all that apply), about your shop (optional), products (optional).
3. Photos (can be skipped): an avatar or logo, and up to 8 product photos. The step says these are public on the vendor page.
4. Contact: mobile number (required, shown to organizers on applications, never on the public page), and social media links (optional, public).
5. **Done:** a preview of the vendor profile with a link to the public page, events open to vendors that accept their categories, and a "Finish your profile" checklist. Vendors can now apply to events. Permits are not saved to the profile: they are uploaded with each application (flow 4).

*Organizer (4 steps)*
1. Role.
2. Organizer page: display name (required), page link (editable), logo (optional), city, about (optional).
3. Contact: mobile number (required), contact email (required for approval, can differ from the login email).
4. Get approved: at least one link to social media pages or past event posts (these also show on the organizer page), a "What we check" list, the 1 to 2 business day review target, and two buttons: **Submit for review** or **Do this later**.
5. **Submitted:** the status is "Pending review", with a short timeline (submitted, reviewed, approved), a "Create your first event as a draft" next step, a preview of the organizer page, and the support email. With **Do this later**, approval stays at `not submitted` and the organizer can still create drafts (flow 2 covers the review).

With both roles, a switch moves the user between the vendor and organizer dashboards.

**Edge cases**
- **The user leaves onboarding half-way (Finish later, or closes the tab):** next time they continue from the step they stopped at. Spec §1.1.
- **The user picks a different role in step 1 than at signup:** the step 1 answer wins. The signup choice only pre-selects. **(screen)**
- **The user picks both roles:** the vendor flow runs first, then the organizer flow. Step 1 is shown once, and each flow shows its own "Step N of 4". Spec §1.1.
- **The user finished onboarding late and tries to act too early:** a vendor can't apply until the shop name, mobile number, and a product category are set, and an organizer can't create an event until the display name and mobile number are set. The screen sends them back to the missing step. Spec §1.1. **(screen)**
- **The vendor skips the photos step:** the "Finish your profile" checklist reminds them later. **(screen)**
- **Verification link expired:** the user sees "This link has expired" and a button to send a new one. **(screen)**
- **Forgot password:** the user asks for a reset link by email, then sets a new password. The link expires. **(screen)**
- **Signs in with Google using an email that already has an account:** it opens the same account, not a new one. If that account's email was never verified, Google verifies it and the old password stops working. Spec §1.
- **The terms or privacy notice changed since they last signed in:** they see the new version and accept it before continuing. Spec §1.
- **Email typo at signup:** the email isn't verified, so the account stays unconfirmed until the user fixes it. **(screen)**

**Acceptance criteria (Phase 1)**
- Signup needs a full name, a valid email, a password of 8 to 128 characters, "I'm 18 or older", and the terms and privacy acceptance. Both agreements are recorded with the current versions, and the age confirmation with its time.
- After signup the user sees "Check your inbox" and can send the link again. They can't log in until the email is confirmed. The link works for 24 hours, signs them in, and opens onboarding with the signup choice pre-selected.
- An expired or used link shows "This link has expired" with a way to send a new one.
- An email that already has an account is told so, with a Log in link.
- Log in with a wrong password says "Wrong email or password." 5 failed tries for one email, from any address, lock that email for 15 minutes; a password reset lifts the lock. Each address is also rate limited.
- Forgot password always answers the same way, whether or not the email has an account. The reset link works for 1 hour, once, and signs the user out everywhere.
- A Google signup, or a user whose accepted terms or privacy version is older than the current one, sees `/account/legal` before any other page.
- Google sign-in with the email of an account that was never confirmed opens that account, confirms the email, and removes its password.
- Onboarding step 1 adds the chosen roles (organizers start at `not_submitted`). Each step saves its fields, the furthest step per role is kept, and the user continues from there. With both roles, the vendor flow runs first.
- Vendor: shop name and at least one category are required, the about text is at most 300 characters, the page link comes from the shop name (a number is added if taken), photos can be skipped, and the mobile number must be a Philippine mobile number. Only the user's own ready files of the right kind can be attached.
- Organizer: the page link is checked against taken and reserved words, and the mobile number and contact email are required before a review can be requested.
- The vendor done screen shows the profile preview and the "Finish your profile" checklist. The organizer done screen shows "Pending review" and the timeline, or a nudge to get approved after "Do this later".

## 2. Get approved as an organizer

*This is step 4 of organizer onboarding (flow 1). An organizer who chose "Do this later" starts here from `/organizer/approval`.*

1. The organizer fills in their organizer profile and opens "Get approved".
2. They add a contact number and email, and links to their social media pages and past event posts (at least one link). The links also show on their organizer page.
3. Status changes to **Pending review**. The page says reviews usually take 1 to 2 business days.
4. The admin approves → status is **Approved**, the "Approved by Creavent" badge appears, and an email is sent.
   The admin rejects → the organizer sees the reason and can resubmit.

**Edge cases**
- **No social media or past events to show:** the admin may contact the organizer before deciding, or reject with a reason like "Add a page that shows your past events". Spec §2.1.
- **An organizer who isn't approved tries to open an event:** the button is disabled with "Get approved to open this event to vendors". They can keep editing the draft. Spec §3.1.
- **A rejected organizer disagrees:** they resubmit with better links or email support. Spec §2.1.

**Acceptance criteria (Phase 1)**
- Submit for review needs at least one link, saves the links on the organizer page, and sets the status to `pending_review`. "Do this later" saves the links and leaves it at `not_submitted`.
- A rejected organizer sees the reason and can resubmit, which clears it. An approved or pending organizer can't request again.
- While a review is pending or after approval, the display name, page link, and links can't be changed through onboarding (open question D9).

## 3. Create an event and open it to vendors

*Organizer. Works on a phone.*

1. Create a draft: name, event type (Flea market or Bazaar; Flea market is pre-selected. Pop-up is for vendors, flow 12), dates and daily hours (1 to 7 days in a row, same hours each day, for example Fri to Sun, 4 PM to 10 PM), location, description, cover image, contact details for vendors, and optionally an applications close date and ingress details (for example, "From 3 PM, Gate 2").
2. Set vendor requirements: allowed product categories, limits on similar vendors, required permits (each for every vendor, or for one category only).
3. Check the cancellation and withdrawal policy. It is copied from the organizer's last event. On a first event, edit the example and save it.
4. Optional: upload the vendor floor plan image (layout with empty, numbered slots) at the top of the Slots tab. It stays next to the slot list as a reference while adding slots.
5. Add slots: optional section (for example, Indoor or Outdoor), number, size, optional note, and price (one price for all slots, or per slot). **Add a row of slots** creates a numbered range at once (for example, C-01 to C-06). Choose how slots are filled: **I assign slots** (the default) or **Vendors choose a preferred slot**, and **Slots per vendor** (1 by default, up to 10).
6. Add one or more payment options (for example, GCash and a bank account, each with account details or a QR code) and the payment deadline (24 hours by default).
7. Optional: **Preview as vendor** to check what vendors will see.
8. **Open the event to vendors.** Vendors can now find it and apply. Attendees can't see it yet.

**Edge cases**
- **Required setup is missing:** the "Open to vendors" checklist shows "4 of 5 required steps done" and lists what's missing (name, date, venue and cover; requirements; policy; at least one slot; payment instructions). **(screen)**
- **Organizer edits the policy after vendors applied:** vendors who already applied keep the version they accepted. New applicants see the new one. Spec §3.7.
- **Organizer changes the price or GCash number after slots are assigned:** only new assignments use the new values. Vendors who already have slots keep what they were shown. Spec §6.1.
- **Organizer tries to delete or rename an assigned or reserved slot:** blocked with "Remove the vendor from this slot first". Spec §3.4.
- **The market runs Friday to Sunday:** the organizer sets a start and end date. Each slot covers all three days and is paid once. Vendors can't book a single day. Spec §3.1.1.
- **The hours differ on Sunday, or the market runs past midnight:** not supported. The organizer uses the main hours and explains the difference in the description. Spec §3.1.1. **(screen)**
- **Slot numbers on the image don't match the slot list:** the system doesn't check. The organizer fixes the image or the list. **(screen: the upload step reminds them)**
- **Vendors choose a preferred slot, but there's no floor plan image:** vendors still pick from the list, grouped by section with size and note. The Slots tab suggests uploading one. **(screen)**
- **Organizer switches to "I assign slots" after some vendors chose a preference:** those preferences are kept and still shown when assigning. New applicants don't see the choice. Spec §3.4.
- **Organizer keeps a slot for their own booth or a sponsor:** they tick **Set aside this slot** in the slot's Edit dialog and add a note only they see. Vendors see it as Taken, and it can't be assigned. Unticking opens it again. A slot with a vendor can't be set aside. Decision P1. **(screen)**

**Acceptance criteria (Phase 2)**

*Create a draft and the Details tab*
- Only a user with the organizer role (not suspended) whose organizer page has a display name and whose account has a mobile number can create an event. Others are sent to the missing onboarding step. Approval is not needed to create or edit a draft.
- `/organizer/events/new` asks for the event name and type (Flea market pre-selected, active types only). Saving creates a `draft` with a page link made from the name (a number is added if taken) and opens the setup page on Details. Decided 2026-11-14.
- Details saves the name, type, description, start and end date, opening and closing time, venue name, address, city, cover, contact details for vendors, applications close date, and ingress details. Every field but the name may be empty while the event is a draft.
- An event runs 1 to 7 days in a row, and the closing time is later than the opening time. The applications close date is not after the start. Each break is refused with a message on its field. Times are in Asia/Manila.
- The schedule preview reads "Sat, Jan 16 · 5 PM to 11 PM" for one day and "Fri, Jan 15 to Sun, Jan 17 · 5 PM to 11 PM daily" for several.
- The cover photo is at least 1280 x 720 px. After picking it, the organizer drags and zooms a 16:9 frame (keeping at least 1280 x 720 of the photo), and the cover is stored as that frame. Cancel leaves the cover as it was. Replacing it retires the old file. Decided 2026-11-15.
- Only the event's organizer can read or change its setup. Anyone else gets "Not found".

*Requirements and policy*
- The organizer picks accepted categories (active ones), each with an optional limit of 1 or more, and adds documents with a name and "Every vendor" or one accepted category. A document for a category that isn't accepted is refused.
- A new event's policy is copied from the organizer's most recent other event that has one, and the Policy tab names that event. On a first event the tab shows the example policy, which counts for the checklist only after it is saved.

*Payments*
- The organizer adds one or more payment options (channel, label, account name and number, optional QR, optional note) and the deadline in hours (1 to 168, 24 by default). Removing an option turns it off instead of deleting it.
- The QR is a private image. Only the organizer (and admins) can open it in Phase 2, through a link that expires in 5 minutes.

*Slots and floor plans*
- The organizer adds, edits, and removes slots (label, optional section, size, note, price). Labels are unique in the event. A slot without its own price uses the default price. Prices are 0 or more.
- **Add a row of slots** makes labels from a prefix and a number range (for example C, 01 to 06 → C-01 to C-06), keeping the zero padding, at most 200 at once. A label that already exists stops the whole row with a message.
- The slot mode ("I assign slots" by default, or "Vendors choose a preferred slot") can be changed at any time.
- **Slots per vendor** (1 to 10) is a select on the Slots tab, saved with the other slot settings. Decision P2.
- The slot's Edit dialog has **Set aside this slot** with an optional "What it's for" note. A set-aside slot shows "Set aside" and the note in the slot list, is hatched on Vendors and slots, and counts under "Set aside" instead of open. Setting aside a slot with a vendor is refused with "A-01 has a vendor. Remove the vendor from it first." Decision P1.
- The vendor floor plan is uploaded on the Slots tab and shown next to the list (behind "Show floor plan" on phones). The public floor plan has its own tab. Both are optional images up to 10 MB.

*Open to vendors*
- The checklist counts five required steps: name, dates, venue (name, address, city) and cover; at least one accepted category; a saved policy; at least one slot; at least one active payment option. It says "N of 5 required steps done" and links to each missing step.
- **Open to vendors** needs every step done and an approved, not suspended organizer. Otherwise the button is disabled with the reason, and the API refuses it. Opening sets the status to `open_to_vendors`, records the time, and opens applications. Decided 2026-11-14.
- The organizer can close and reopen applications while the event is open to vendors. Status changes go through one function and are written to the audit log.
- While the event is open, a save that would undo a required step (for example removing the last slot or the last payment option, or clearing the venue) is refused.
- **Preview as vendor** shows the event page as a vendor sees it, at any status.
- **Delete draft** deletes a draft for good after "Delete this draft? … This can't be undone.", with its requirements, slots, and payment options, retires its pictures, and is written to the audit log. Any other status is refused with "Only drafts can be deleted. Cancel this event instead." Decided 2026-11-15.

*Organizer dashboard (first version)*
- `/organizer` lists the organizer's events in Upcoming (ends today or later, or no date yet) and Past tabs, each with the date, name, type tag, venue, status, slot count, and the next step ("Add payment details", "Open to vendors", "Get approved to open", "Applications open"). **Create event** leads to `/organizer/events/new`.

## 4. Find an event and apply

*Vendor, mobile-first.*

1. Browse upcoming events (open to vendors or already announced). Filter by date and location. Each event shows the vendor's remaining spots in their categories, when the organizer set a limit.
2. Open an event: type, date, location, the applications close date, requirements (accepted categories with spots left, and the documents to upload), slots grouped by section with prices and how many are open, vendor floor plan, policy, organizer contact details, and the "Approved by Creavent" badge.
3. Tap **Apply**. Pick the categories and upload the required permits. When the event allows more than one slot per vendor, say how many slots. If the organizer lets vendors choose, pick preferred slots (up to that many) from the floor plan and the list of open slots, or "No preference". Applying means the vendor accepts the event policy.
4. Status shows **Submitted**. The vendor waits for the organizer.

**Edge cases**
- **Vendor's product category isn't allowed at this event:** the event page says which categories are accepted before they apply. **(screen)**
- **Applications are closed (by the organizer, or the close date passed):** "Apply" is replaced with "Applications closed". The vendor can still contact the organizer with the details on the page. **(screen)**
- **Vendor changes their mind before a decision:** they withdraw the application, and the organizer gets an email. They can apply again later. Spec §4.2.
- **Vendor was declined before:** they can apply again. Spec §3.3.
- **Vendor was removed before:** they can apply again only if the organizer allowed it. Otherwise they see "You can't reapply to this event". Spec §3.3.
- **The slot they want is taken:** it shows as Taken and can't be picked. They pick another or "No preference". Spec §4.3.
- **Another vendor prefers the same slot:** both can pick it, and neither sees the other's choice. The organizer decides. Spec §5.
- **Vendor wants a different preferred slot after applying:** until a slot is assigned they change it, or pick "No preference", from the application page. With an unpaid slot they pick another slot, which releases the assigned one. Spec §4.3.
- **Vendor needs two slots for a bigger setup:** they pick 2 under "How many slots?" (when the organizer allows it), and up to two preferred slots. When they're full, another slot can't be picked until one is unpicked. The number can't be changed after applying. Decision P4.
- **Vendor asks for more slots than the event allows:** refused with "This event allows up to 2 slots per vendor". Decision P2.

**Acceptance criteria (Phase 2: finding events)**
- `/vendor/events` lists visible events that are open to vendors or announced and end today or later, soonest first, with search by name or venue, a date filter (Any date, This weekend, Next 30 days), and a city filter. Each shows the date, type, status, name, schedule, venue, the organizer with "Approved by Creavent", the slot fee range, the applications close date, "Choose a preferred slot" when the event allows it, and spots left in the vendor's categories when the organizer set a limit.
- The vendor view of `/events/[slug]` shows the applications close date, accepted categories with limit and spots left, the documents to upload (marking those for one category), slots grouped by section (or by label prefix) with size, note, price, and open count, the vendor floor plan, the policy, the summary (fee range, applications close, pay within, paid to), and the contact details for vendors. Apply is shown, or "Applications closed" when applications are closed or the close date passed. The Apply page itself comes in Phase 3.
- A draft event is "Not found" to vendors. A signed-out visitor sees "This event isn't public yet" for an event that is open to vendors. The event's organizer sees the vendor view through Preview as vendor at any status.

**Acceptance criteria (Phase 3: applying)**
- `/vendor/events/[slug]/apply` lists the vendor's categories that the event accepts, with spots left (the limit minus approved vendors), the documents for the picked categories (a category's own document appears once it is picked), the policy, and, when the event lets vendors choose, the slots grouped by section, each Open or Taken, plus "No preference" and "Your pick isn't reserved until the organizer assigns it."
- Applying needs the vendor role (not suspended), a shop name, mobile number, and a category, and an event that is accepting applications. Each category is one the vendor sells and the event accepts. Every required document for the picked categories is uploaded: an image or PDF, up to 3 files per document, private, each file used by one application only. A preferred slot is kept only in "Vendors choose a preferred slot" mode and must be an open slot of the event.
- The application starts as `submitted` with a copy of the policy, and the organizer gets the "New application" email. One active application per vendor per event, also refused by the database.
- The form says why a vendor can't apply instead of showing the fields: applications closed, already applied (with a link to the application), "You can't reapply to this event" after a removal without permission, no accepted category, or an unfinished profile.
- A `submitted` application can be withdrawn. The organizer gets an email, and the vendor can apply again. A decided application can't be withdrawn.
- The event page and Browse events show the vendor's own status. The event page links to the application instead of Apply, and offers "Apply again" after a decline or withdrawal.
- Only the vendor, the event's organizer, and admins can open an application document. PDFs download, named from the purpose and date.

**Acceptance criteria (Phase 3 review: change of plans, decided 2026-11-15)**
- While applied or approved without a slot, the application page shows the preferred slot with **Change slot** and **No preference** (when the event lets vendors choose) and **Withdraw application**, each with a confirm step where needed.
- With an assigned, unpaid slot, a **Change of plans?** panel offers **Pick another slot** (only when the event lets vendors choose), **Release slot**, and **Withdraw from this event**. With several slots they read **Pick other slots** and **Release slots B-03, B-04**, and each acts on all of them together (decision P6). Picking another slot releases the assigned one and sets the new open slot as the preference; the organizer gets the slot-released email naming the new pick. Withdrawing releases the slot and archives its payment. A reserved (paid) slot refuses all three: the vendor contacts the organizer.
- `/vendor/applications/[id]/slot` shows the slots by section, open or taken, and saves the new pick as a slot change or a preference.
- The progress timeline only counts an active slot, so after a release it goes back to "Slot assigned: waiting for the organizer". Every change refreshes the other screens (lists, dashboards, Vendors and slots) without a reload.
- `/vendor/applications` splits Active from Past and closed, with the next step for each.

**Acceptance criteria (Phase 3 review: the organizer's Applications page, decided 2026-11-15)**
- The organizer menu has **Applications** with the number of applications waiting for review. `/organizer/applications` lists applications across every event, waiting ones first and oldest at the top, with a summary (waiting with the oldest date, approved without a slot with the open slots, proofs to check with their total), status chips with counts, an event filter, and a shop search.
- Each card shows the vendor's logo or initials, the event, category chips, the documents ("2 documents, 1 PDF", or a required one missing), how long it has waited, and the preferred or assigned slot. The whole card opens `/organizer/applications/[id]`, as do the cards on an event's Applications tab.
- The detail page shows the shop (about, photos, products, link to the shop page), the documents with the missing ones, the preferred slot with the floor plan and who else prefers it, the vendor's note and policy acceptance date, contact (call and text), the history at the event, and "Next waiting". Its actions follow the stage: approve or decline with a note and the category counter; Assign a slot; the slot and payment status with a link to Vendors and slots; Remove from this event; and allow or block reapplying after a removal.

**Acceptance criteria (Phase 3: reapplying after removal)**
- When removing a vendor, the organizer chooses whether they can apply again. Later, on Applications under Removed, each removed application shows "Can apply again" or "Can't apply again" with a button to change it. The change is audit logged. Only removed applications can change, and only by the event's organizer.
- A blocked vendor sees "You can't reapply to this event." on their application page, on the event page (instead of Apply), and on the apply page, and the API refuses a new application. An allowed vendor sees "The organizer lets you apply to this event again." with Apply again.
- Applying again creates a new application. The removed one stays, with its note and payment records. Only the latest removal decides whether the vendor can apply.

## 5. Review applications

*Organizer.*

1. An email arrives: "New application".
2. Open the application: the vendor's profile, contact number, categories, permits, and preferred slot (if the event lets vendors choose). A counter shows category fill, for example "Food: 4 of 5 accepted".
3. **Approve** or **Decline**, with an optional note. The vendor gets an email.

**Edge cases**
- **The category limit is already reached:** the counter shows it, but the organizer can still approve. The system doesn't auto-reject. Spec §3.2.
- **All slots are taken:** the organizer can still approve, in case a slot opens later. Spec §3.3.
- **Organizer closes applications with some still waiting:** the waiting ones can still be reviewed. **(screen)**
- **A permit looks wrong or is missing:** the organizer declines with a note, or contacts the vendor first. **(screen)**

**Acceptance criteria (Phase 3)**
- `/organizer/events/[id]/applications` shares a header with Vendors and slots and Event setup (tabs), shows "Applications: N new", and a counter per accepted category ("Food and drinks: 5 of 5 accepted"). Event setup links to both pages once the event is open.
- Applications are listed oldest first, filtered by Waiting (the default), Approved, Declined, Withdrawn, Removed, and All. Each shows the shop (linked to its vendor page), categories, the date applied, the vendor's name and mobile number (tap to call), the preferred slot ("No preference", "taken by another vendor", or "B-03 is no longer available"), the documents (opened through the private file route), and the vendor's note.
- Approve or Decline opens a confirm step with an optional note. Only a `submitted` application can be decided. Going over a category limit, full slots, and closed applications never block a decision. The vendor gets the approved or declined email, with the note.
- Only the event's organizer (role not suspended) can see or decide them. Another organizer gets Not found. A hidden event refuses decisions.

## 6. Assign a slot

*The vendor's application must be approved first.*

1. The organizer opens the "Approved, no slot" list and assigns each vendor to an open slot. A vendor's preferred slot is selected for them when it's still open.
2. The vendor gets an email with the slot number, amount, payment instructions, and deadline (flow 7).

**Edge cases**
- **No slots are open:** the vendor stays in the "Approved, no slot" list. The vendor sees "No slot assigned yet". There's no waitlist. Spec §5.
- **Vendor needs a different slot:** the organizer removes them from the slot and assigns another. There's no "move" button. Spec §5.
- **Vendor already has a slot:** they can't be assigned more at the same event. To give them other slots, they release theirs or the organizer removes them. Spec §5, decision P5.
- **Vendor asked for 2 slots:** the Assign dialog lets the organizer pick up to 2 open slots, with their open preferred slots selected, and shows the total. They get one email with both slots and the total. Assigning more than asked for is refused. Decisions P3, P5. **(screen)**
- **The organizer has only one slot left for a vendor who asked for 2:** they can assign just that one. The amount is that slot's price. Decision P5.
- **The preferred slot was given to someone else:** the Assign slot dialog says "Preferred slot taken: E-11", and the organizer picks another. Spec §5. **(screen)**
- **Two vendors prefer the same slot:** the slot shows "Preferred by 2". The organizer assigns one, and the other's preferred slot then shows as taken. Spec §5. **(screen)**

**Acceptance criteria (Phase 3)**
- `/organizer/events/[id]/vendors` starts with slots at a glance: counts of reserved, assigned, overdue, and open slots, and every slot by section as a tile showing its state and how many waiting vendors prefer it.
- "Approved, no slot yet" lists approved vendors without an active slot, with their preferred slot ("prefers A-05", "Preferred A-01 is taken", or "no longer available"). The button reads "Assign A-05" when the preference is open, otherwise "Assign slot".
- The Assign slot dialog shows only open slots by section, selects the preferred slot when it's open (or says "Preferred slot taken: A-01"), and shows the amount due and the pay-within hours.
- Assigning needs an approved application of this event, an open, not deleted slot of this event, and a vendor with no active slot there. The database refuses a second active assignment for a slot or for a vendor at an event.
- The slot's price (or the event's default) and the active payment options are copied onto the assignment. The deadline is the assignment time plus the event's pay-within hours, never after the event starts. A `pending` payment is created, the change is audit logged, and the vendor gets the slot-assigned email with the slot, amount, deadline, and payment options.
- Vendors then see the slot as Taken on the apply form, the event page counts it, and a taken slot can't be chosen as a preference. An assigned or reserved slot can't be deleted or renamed, but its price can change for later assignments. Vendors with an active slot can open the event's payment QR.
- An assigned slot whose payment is still pending or rejected after the deadline shows as Overdue, both on its tile and in the vendor list.

**Acceptance criteria (Phase 3: the vendor's application pages)**
- `/vendor/applications` lists every application, newest first, with the event's date, the combined status (Submitted, Approved, Slot assigned, Reserved, Declined, Withdrawn, Removed), the slot and amount once assigned, and "Pay by" while payment is due. Each opens its application page. With none, it links to Browse events.
- `/vendor/applications/[id]` opens only for the vendor who applied (anyone else gets Not found). It shows the event, the status with the organizer's note, the preferred slot until a slot is assigned, the assigned slot with its size, note, and locked amount, "Pay by" with the time left, the payment options copied at assignment with copy buttons and the QR code, the notice that Creavent doesn't hold or guarantee payments, the 5-step timeline, the organizer's name, mobile number, and contact email, and the ingress details once the vendor has a slot. A declined or withdrawn application offers "Apply again".

## 7. Pay and confirm payment

*Payment happens outside Creavent. The app only tracks proof.*

**Vendor**
1. The payment screen shows the amount due, the organizer's account details or QR code (with copy buttons), the deadline ("Pay by Sat, 3 Jan, 6:00 PM", and the time left), and a notice that Creavent doesn't hold or guarantee payments.
2. The vendor pays using one of the organizer's payment options (for example, GCash or a bank transfer).
3. The vendor uploads a screenshot of the payment, selects the option they paid with, and enters the amount sent and an optional reference number. Status: **Submitted**.

**Organizer**
4. An email arrives: "Proof of payment uploaded".
5. The organizer sees which option the vendor paid with, compares the screenshot with the amount due, and checks the reference number in that account's history.
6. **Approve** → the slot is **Reserved**, and the vendor appears on the accepted-vendor list.
   **Reject** with a reason → the vendor can upload new proof.

**Edge cases**
- **Blurry or wrong screenshot:** the organizer rejects it with "Screenshot is unreadable". The vendor re-uploads. Spec §6.3.
- **Vendor paid too little (₱400 of ₱500):** the organizer rejects it with "Short by ₱100". The vendor sends the rest and uploads a screenshot of the second payment. Spec §6.3.
- **Deadline passes with no proof:** nothing happens on its own. The organizer sees the payment marked **Overdue** and can wait or remove the vendor (flow 9). Spec §6.4.
- **Vendor needs more time:** they contact the organizer, who simply doesn't remove them. Spec §6.4.
- **Vendor paid in cash, or someone else paid for them:** the organizer taps **Mark paid** (approve without a proof image) and adds a required note, for example "Paid cash at the office". Spec §6.3.
- **The organizer's payment details looked suspicious:** the vendor can report the organizer with the report button. Spec §6.6.

**Acceptance criteria (Phase 3)**
- While the slot is assigned and the payment is pending or rejected, the vendor's application page has "2. Upload your proof of payment": a screenshot (JPEG, PNG, or WebP, private), the option paid with (one of the options copied at assignment, required), the amount sent (filled in with the amount due), and an optional reference number. Sending it makes the payment `submitted`, and the organizer gets the "Proof of payment" email. A second proof can't be sent while one waits for review. After a rejection the page shows the reason and the form again.
- On Vendors and slots, the vendor list filters by All, Needs attention (overdue, proof submitted, or proof rejected), and Reserved. Each row shows the slot, shop, amount, deadline ("was due" when overdue), payment status (Waiting, Proof submitted, Proof rejected with the reason, Overdue, Reserved), and the next action.
- Review proof opens the receipt, the amount due and the amount sent, the option paid with, the reference, and a reminder to check that account's history. Approve payment makes the proof and payment approved (amount paid taken from the amount sent) and the slot `reserved`, and emails the vendor. Reject needs a reason, makes the payment `rejected`, and emails the vendor the reason.
- Mark paid approves a payment without a proof, with a required note (for example, "Paid cash at the office"). The slot becomes `reserved` and the vendor is emailed.
- A proof can be decided once. Nothing can be approved or sent after the slot is reserved. Only the event's organizer can review, and a hidden event refuses it. A proof image opens only for the vendor who sent it, the event's organizer, and admins.

**Acceptance criteria (Phase 3: dashboards)**
- `/organizer` shows "To do for <event>" for each upcoming event open to vendors or announced that has something waiting: applications to review (with the date of the oldest, linking to Applications), payment proofs to check (with their total, linking to Vendors and slots), payments overdue, and approved vendors with no slot (with the number of open slots). Each event row shows how its slots are filled ("18 reserved · 7 assigned · 5 open") and "Review N applications" as the next step when applications wait.
- `/vendor` shows Needs your action (each payment due, or a rejected proof, with the amount, slot, event, deadline, who to pay and how, and "Upload proof of payment"), the latest applications with their status and "See all", "You're confirmed" for the next event with a reserved slot (slot, organizer contact, ingress details, vendor floor plan), and up to 5 events open to vendors in the vendor's categories, marking those already applied to, with the applications close date.

## 8. Announce the event

*Organizer.*

1. The organizer checks the vendor list.
2. Optional: upload the public floor plan image (layout with vendors placed).
3. Tap **Announce**. The event appears in attendee discovery.

**Edge cases**
- **Some slots are still unpaid when announcing:** a warning lists them, for example "3 slots not yet paid". The organizer can still announce. **(screen)**
- **A reserved vendor drops out after the announcement:** the organizer removes them (flow 9), assigns the slot to another approved vendor or leaves it empty, and uploads an updated public floor plan if needed. Spec §5.

**Acceptance criteria (Phase 4: announce)**
- On an event open to vendors, the event's organizer sees **Announce event** on Vendors and slots and on event setup. It opens a confirm step that says the event goes on the listing and how many vendors with a confirmed slot will show. When slots are assigned but not paid, it says how many ("7 slots aren't paid yet"), lists the overdue ones and those with a proof waiting, and says they stay off the event page until their payment is approved. When there is no public floor plan, it says it's optional and links to upload one.
- Announcing makes the event `announced`, sets `announced_at`, writes the audit log, and puts it on the listing at once (decision Q1). Applications stay as they were.
- Announcing is refused for an event that isn't open to vendors, has ended, or is hidden, and for anyone but its organizer (decision Q7).
- For 10 minutes after announcing, the organizer can undo it (Undo on the confirmation, or Undo announce in More actions). The event goes back to open to vendors and off the listing, with slots, payments, and applications unchanged and no emails. After 10 minutes the undo is refused with "You can undo an announcement for 10 minutes. Edit or cancel the event instead." (decision Q9)
- The hourly job marks announced events whose last day has ended as `completed` and sets `completed_at`. It has no user to write in the audit log, so `completed_at` is the record. Events still only open to vendors are left as they are (decision Q3).

## 9. Release, remove, change, or cancel

**Vendor releases an assigned slot (not yet paid and approved)**
1. Tap **Release** → confirm. The slot opens again, and the organizer gets an email. Organizers can't turn this off.

**Vendor wants out after the slot is reserved**
1. The vendor contacts the organizer using the contact details on the event.
2. The organizer decides under their own policy and removes the vendor if they agree. Refunds happen between the two of them.

**Organizer removes a vendor**
1. Tap **Remove** on the vendor → choose whether they can reapply → confirm.
2. The slot opens again, and the vendor gets an email. Payment records are kept read-only for both sides.

**Organizer changes date, time, or location**
1. Edit the event → save. Applied and confirmed vendors get an email.

**Organizer cancels the event**
1. Tap **Cancel event** → confirm. Applied and confirmed vendors get an email. Refunds happen outside Creavent.

**Edge cases**
- **Vendor released by mistake:** the slot is open again. They contact the organizer, who can assign it to them again. **(screen: the confirm step says this)**
- **Vendor and organizer disagree about a refund:** Creavent doesn't decide. Both sides can still download the payment records as evidence. Spec §6.6.
- **Vendor is removed and wants their screenshots:** they can still view and download them until 90 days after the event. Spec §6.7.

**Acceptance criteria (Phase 3: release, remove, change)**
- A vendor whose slot is assigned (payment not yet approved) sees "Release slot B-04" on the application page. A confirm step says the slot opens for others and that the organizer can assign it again if it was a mistake. Releasing ends the assignment as `released`, archives the payment and proofs, keeps the application approved (so the vendor is back in "Approved, no slot yet"), and emails the organizer. A reserved slot can't be released: the page says to contact the organizer.
- The organizer can remove any approved vendor, with or without a slot, from Vendors and slots. The confirm step asks whether they can apply again (required) and takes an optional note. Removing makes the application `removed` with that choice, ends an active assignment as `removed`, opens the slot, archives the payment and proofs, and emails the vendor. It works on a hidden event too, so an organizer can still let vendors go.
- Archived screenshots stay readable for the vendor (under "Payment records" on the application page), the organizer, and admins.
- There is no move: to change a slot, the organizer removes the vendor and assigns another slot once they're approved again.

**Acceptance criteria (Phase 4: change and cancel)**
- Saving a change to the dates, hours, venue, address, or city of an event open to vendors or announced emails each vendor with an active application (decision Q6) with the old and new values and their slot, if any. Other saves send nothing. Drafts send nothing (decision Q8).
- On an event open to vendors or announced, the organizer sees **Cancel event** in event setup. The confirm step says it can't be undone, how many vendors are emailed, that the page stays up marked canceled, and that refunds are between them under the event policy. It takes an optional reason (decision Q4).
- Canceling makes the event `canceled`, sets `canceled_at` and the reason, ends every active assignment as `canceled` (opening no slots for new vendors), archives their payments and proofs, writes the audit log, and emails each vendor with an active application, with the reason and the organizer's contact details. Applications keep their status (decision Q7).
- A canceled event can't be edited, announced, applied to, or paid for. Archived payment records stay readable for both sides.

## 10. Discover events and vendors

*Attendee. No account.*

1. Open Creavent → see upcoming announced events, soonest first. Switch between **List** (This weekend, Next weekend, Later) and **Calendar**, and use the "Next 7 days" strip. A Friday to Sunday market shows on each of its days in the calendar. Filter by event type (All, Flea markets, Bazaars, Pop-ups), location, and date. A pop-up card shows the host's shop name instead of an organizer. Spec §7.3.
2. Open an event: type, schedule, location with directions, description, organizer with the "Approved by Creavent" badge, public floor plan image, and the vendor list with each vendor's category and slot number (filter by category).
3. Tap the organizer to open their organizer page: about, social links, upcoming and past events. Spec §7.1.
4. Tap a vendor's name in the vendor list to open their vendor page: shop details, photos, social links, where to find them next, and where they've sold. Spec §7.2.
5. Or open a pop-up: schedule, location with directions, description, and the host block (shop, badge, "Joined Nov 2026 · Sold at 3 Creavent events", categories, photos, social links), with a link to the vendor page. Spec §4.7, §7.

**Edge cases**
- **Attendee wants to ask a vendor a question:** there's no contact option. The page shows the public details and social links only. Spec §7.2.
- **A vendor's page is not available (the vendor is suspended or the account was deleted):** the page shows "Not found". Spec §7.2. The event's vendor list still shows that vendor's name, without a link. Spec §7.
- **The "Where they've sold" list is empty:** the page shows the profile only. **(screen)**
- **Attendee wants to ask the organizer a question:** there's no contact option in the MVP. The page shows the public details and social links only. Spec §7.
- **Attendee wants to report a fake event:** they email the support address shown on the page. Spec §7.
- **An event link is shared before announcement:** attendees can't see it yet. **(screen: "This event isn't public yet")**
- **Attendee suspects a pop-up is fake:** they email the support address. Signed-in users pick "Fake or misleading event" on the report button. Spec §2.2.
- **A pop-up was canceled:** its page stays up marked canceled, with the host's note. Spec §4.7.

**Acceptance criteria (Phase 4: public discovery)**
- `/` lists visible announced events that end today or later (Manila days), soonest first, grouped as This weekend, Next weekend, and Later (spec §7.3). Each card shows the cover, type tag, date or date range with the number of days, hours, venue and city, and the organizer with the "Approved by Creavent" seal.
- The search box matches the event name, venue, address, city, and organizer name (decision Q5). Type chips show counts, and the city and date filters (Any date, This weekend, Next 2 weeks, next month, Pick dates) combine with search. When nothing matches, the page says so with "Show any date" and "Clear all".
- The "Next 7 days" strip marks today and every day that has an announced event (every day of a multi-day event). Calendar shows a month grid on desktop and a compact month on phones, with the selected day's events listed.
- "Sell at these events" shows how many events accept applications. It goes to sign up, or to Browse events for a signed-in vendor.
- `/events/[slug]` shows the public view of an announced or completed event to everyone: cover, type, schedule, venue with Get directions and Copy link, confirmed vendor count, description, organizer card, public floor plan, and the vendors with a `reserved` slot with their categories and slot numbers, filterable by category, with "Show all" past 9. A vendor whose page isn't available shows without a link, and a deleted account as "Deleted user". It has Open Graph tags with the cover.
- A completed event says it has ended. A canceled event says so, with the organizer's note, and hides the vendor list. One canceled before it was announced shows signed-out visitors only its name, dates, and "This event was canceled" (decision Q2). Signed-in vendors keep the vendor view, marked canceled.
- The event's organizer sees the public view with a "Manage event" bar. An event open to vendors shows visitors "This event isn't public yet". Drafts and hidden events are Not found to everyone else.
- `/organizers/[slug]` shows the profile, the seal (when approved and not suspended), the count of completed events, upcoming announced events, and past completed events. Not found while the organizer role is suspended or the account is deleted.
- `/vendors/[slug]` shows the profile, up to 8 photos, "Find them next at" with the slot numbers, and "Where they've sold" (data model §7). With no events, that section is left out. Phone, email, applications, documents, and payments are never shown. Not found while the vendor role is suspended or the account is deleted.
- Changing an event, a profile, or a reserved slot refreshes the affected public pages right away (decision Q1).
- `/approved`, `/terms`, `/privacy`, and `/support` match the mockups.

**Acceptance criteria (Phase 6: pop-ups in discovery)**
- An announced, visible pop-up is on `/`, the calendar, and the "Next 7 days" strip like any event, with the Pop-up tag and the host's shop name and badge on its card. The Pop-ups type chip counts only pop-ups. Search matches the host's shop name.
- `/events/[slug]` for a pop-up shows the public view with the host block, and no vendor count, vendor list, floor plan, vendor view, or contact details, to every viewer. The badge shows only while the host is approved and not suspended. The history line uses the vendor page's count.
- The host sees the public view with "Manage pop-up". A draft or hidden pop-up is Not found to everyone else, except admins.
- `/vendors/[slug]` lists the vendor's announced pop-up in "Find them next at" (marked "Pop-up", when it is their next event) and announced or completed pop-ups in "Where they've sold" and its count. Canceled and hidden pop-ups are left out.
- Announcing, editing, canceling, hiding, or showing a pop-up refreshes the listing, its page, and the host's vendor page right away (decision Q1). Terms and privacy show their current version and date, with placeholder text until the legal review.

## 11. Approve organizers and hosts, handle reports, suspend

*Admin.*

**Organizer approval**
1. Open the approval queue → check the organizer's links and profile → approve, or reject with a reason.


**Acceptance criteria for organizer approval (Phase 1)**
- Only admins can open the queue or decide. The queue lists `pending_review` organizers oldest first, with links count, business days waiting against the 2-day target, and resubmissions marked.
- The detail page shows the links to check, the profile, the contact details, the account, and "N of M in queue" with Next.
- Approve or reject (a reason is required) writes the review, an audit log row with the before and after status, and the approved or rejected email in one transaction. Only a `pending_review` request can be decided.

**Pop-up host approval** (spec §4.7)
1. Open the same queue → host requests are tagged "Pop-up host" → check the vendor's social links, profile, photos, and past events → approve, or reject with a reason.

**Acceptance criteria for host approval (Phase 6)**
- `pending_review` vendor rows appear in `/admin/approvals` with organizer requests, oldest first, tagged "Pop-up host". The detail page shows the vendor profile, photos, social links, and events sold at.
- Approve or reject (a reason is required) sets `approval_source` `reviewed`, writes the review, a `host_approval.*` audit row, and the `host_approved` or `host_rejected` email in one transaction. Only a `pending_review` request can be decided.
- On the vendor's user page, an admin can **Revoke host approval** of an approved host with a required reason. It sets `rejected` with the reason and `host_revoked_at`, hides every announced pop-up of that host with the same reason, writes the audit rows, and sends `host_approval_revoked` (and no `event_hidden` emails). The vendor role keeps working.
- Suspending a vendor role hides that vendor's announced pop-ups with the suspension reason, without `event_hidden` emails. Reinstating leaves them hidden.

**Reports**
1. A report arrives from the report button, or the admin adds one from a support email.
2. Open the report (reports on the same event or user are grouped) → look at the user or event → add an internal note → dismiss, hide the event, suspend the user's role, or, for a pop-up or its host, revoke host approval.
3. Hiding an event needs a reason, which is emailed to the organizer, or to the host of a pop-up.

**Acceptance criteria for reports (Phase 5)**
- Signed-in users see "Report this event" (or organizer, or vendor) at the bottom of the public page, choose a reason, and get a reference number. Signed-out visitors, and the page's owner, see the support email instead. One open report per person and target.
- Only admins can open the queue, add a report from a support email, or decide. Open reports are grouped by target, oldest first. A decision resolves every open report in the group, writes `report.resolve` audit rows, and saves the internal note.
- Hiding the event needs a reason, which is emailed to the organizer. Suspending needs a reason, shown in the app: an event report suspends the organizer role, a user report one of the user's roles. A resolved group can't be decided again, and shows who decided and when.

**Acceptance criteria for reports on pop-ups (Phase 6)**
- The report reasons are Fake account, Fake or misleading event, Scam, Inappropriate content, and Something else. Existing `fake_account` reports keep their reason.
- On a report about a pop-up, suspending suspends the host's vendor role (which hides their pop-ups), and **Revoke host approval** is offered. On a report about a vendor who is an approved host, Revoke host approval is offered too. The report is recorded as `host_approval_revoked`.
- Hiding a pop-up from a report emails its host the reason.

**Suspending a role**
1. Choose the role to suspend (vendor or organizer) and write a reason. The user sees the reason in the app. The other role keeps working.

**Suspending an organizer with live events**
1. Suspend the organizer role, with "Also hide their N upcoming events" ticked (decision R1).
2. Email the vendors who applied or have a slot, from the support address.

**Acceptance criteria for users and events (Phase 5)**
- Admins list and search users (name, email, shop, organizer name) filtered by All, Vendors, Organizers, Suspended, and events filtered by status, Reported, Hidden, and Drafts. The header search finds both.
- Suspending or reinstating one role writes an audit row. The suspended role sees a notice with the reason on its pages and can't change anything. The other role keeps working.
- Hiding an event emails the organizer and takes it off every public page. While hidden, the organizer sees the reason, and vendors can't release, pay, change, or withdraw. Showing it again sends no email.
- Each admin view of an application document or proof of payment writes an audit row, shown in the event's history.

**Edge cases**
- **A user needs a data fix the admin pages can't do:** the team fixes it directly in the database. Spec §2.
- **A user asks to delete their account:** the team deletes it by hand. Spec §1.

## 12. Host a pop-up

*Vendor. Works on a phone. Spec §4.7.*

1. From the vendor menu, open **Pop-ups** → tap **Host a pop-up**.
2. The first time, Creavent checks the earned route. A vendor who has sold at a completed Creavent event sees "You're approved to host pop-ups" and goes on. Everyone else can still create a draft, and is shown how to get approved.
3. Fill in the pop-up: name, description, cover (crop to 16:9), start and end date (1 to 7 days), daily hours, and venue. Categories come from the vendor profile.
4. If not approved yet, tap **Get approved** → add at least one social link that shows the shop's real activity → **Submit for review**. The status is "Pending review", with the 1 to 2 business day target. The admin approves (email) or rejects with a reason (email, and the vendor can resubmit).
5. Once approved and the checklist is complete, tap **Announce**. The pop-up is on the event listing right away.
6. Share the link. Edit the details if plans change (the page shows "Details updated"), or **Cancel pop-up** with an optional note.
7. After it ends, the pop-up is marked completed and counts in "Where they've sold". For next week, open it and tap **Duplicate**, then set the new dates and hours.

**Edge cases**
- **A vendor who isn't approved tries to announce:** the button leads to "Get approved to announce" instead. The draft is kept. Spec §4.7.
- **The vendor has no social links yet:** the approval page asks for at least one, and says it will show on their vendor page. **(screen)**
- **An approved host changes their shop name or adds a new social link:** they go back to "Pending review". Their announced pop-ups stay up but can't be edited, and the badge hides until an admin approves again. Spec §4.7.
- **Host approval is revoked, or the vendor role is suspended:** their announced pop-ups are hidden. The vendor sees the reason on their pop-ups and can resubmit for review (after a revoke). Spec §4.7.
- **The pop-up clashes with a market where the vendor has a slot:** nothing stops it. **(screen: no warning)**
- **The vendor wants other vendors at their pop-up:** not possible. They add the organizer role and create a Bazaar or Flea market. Spec §4.7.
- **A pop-up is hidden by an admin:** the host gets an email with the reason, sees a notice, and can't change it. Spec §2.

**Acceptance criteria (Phase 6)**
- Only a vendor whose vendor role isn't suspended can create, edit, announce, cancel, duplicate, or delete their own pop-ups. Organizers can't pick the Pop-up type, and the API refuses a pop-up type on an organizer event or an organizer type on a pop-up.
- Opening Host a pop-up approves a vendor through the earned route when they have a `reserved` assignment at a `completed`, visible event and `host_revoked_at` is null: `approved`, source `earned`, the current links saved as reviewed, no email, no audit row. Otherwise nothing changes.
- Submit for review needs at least one social link, saves the links on the vendor profile, and sets `pending_review`. A pending or approved host can't submit again. A rejected one sees the reason and can resubmit, which clears it.
- An approved host who changes the shop name, or adds a link not in the reviewed links, goes back to `pending_review`. Removing a link or changing anything else keeps the approval.
- A pop-up draft can be created before approval with only a name. Saving checks the date rules (1 to 7 days, closing after opening) as on every event. A pop-up has no categories, requirements, policy, payment options, slots, floor plans, or applications, and the API refuses them.
- Announce works only from `draft`, before the pop-up ends, while not hidden, with every checklist item done, the host `approved` and not suspended, and the vendor's shop name, phone, and a category set. It sets `announced_at`.
- An announced pop-up can be edited while the host is `approved` and the pop-up isn't hidden. Saving sends no email and updates "Details updated". The type can't change.
- Cancel works from `announced`, takes an optional reason, sets `canceled_at`, sends no email, and leaves the page up marked canceled. A canceled pop-up can't be edited or announced.
- Delete works only on drafts and removes the pop-up for good after a confirmation.
- Duplicate makes a new draft with the name, description, and venue, no dates or hours, and a copy of the cover as a new file of the host's.
- The hourly job marks announced pop-ups `completed` after they end.
- `/vendor/popups` lists the host's pop-ups in Upcoming and Past tabs with status and next step. The vendor menu and the phone tab bar have Pop-ups.
- Account deletion is refused while the vendor hosts an announced pop-up that hasn't ended.

