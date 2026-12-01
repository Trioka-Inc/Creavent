# deliveries

The delivery provider interface (`docs/event-shop/03-payments-and-delivery.md` §3, §4, §6, §7).

- `provider.ts`: the types (`Place`, `DeliveryJob`, `QuoteResult`, `BookResult`, `ProviderUpdate`, `DeliveryProvider`) and the registry `deliveryProviders()`, keyed by `delivery_provider`:
  - `staff_maxim`: manual. Its quote is `computeDeliveryFee`, and `book` always answers `needs_staff`, because staff book it in the Maxim app. No external calls.
  - `grabexpress`: the sandbox client.
  - `maxim_business`: reserved. Every method throws "maxim_business is reserved and not built yet".
  - `test_courier` (B8): books at once (`TEST-ORD-0042-<time>`, the formula fee before rounding as its fare) and moves a step every `TEST_COURIER_STEP_SECONDS` from the booking time in its reference, so it keeps no state. "no rider" in the address's notes makes it find no rider. Test mode only.
  - `configuredProviders()` builds the registry from the config; the API injects it as `DELIVERY_PROVIDERS`.
- `grabexpress.ts`: `grabExpress()` (OAuth token kept until an hour before it expires, quote, book, refresh, cancel), `grabStatus()` (Grab states to `delivery_status`), `grabCanCancel()`, `parseGrabWebhook()` and `grabWebhookAuthorized()`.

Never booking twice: each attempt has its own merchant order id (`ORD-0001-1`, `ORD-0001-2`). When a create's outcome is unclear (a timeout or a 5xx), `book` cancels that merchant order id before it answers `retry`, and answers `needs_staff` if it can't confirm nothing was booked. The claim, the one-active-delivery index and the `exclusive` queue are B6's.

B4 uses `quote` at checkout. **B6** (core only) added:

- `delivery-status.ts`: `changeDeliveryStatus`, staff_maxim's moves (01 §3.4, 03 §4.4): `hand_to_staff` when the order is paid (with the `to_book` staff alert) or when staff send it back, `book`, `assign_rider`, `pick_up`, `deliver` (which completes the order) and `fail`. Each writes a `delivery_events` row, staff ones an audit row, and the rider emails.
- `admin-deliveries.service.ts`, `admin-deliveries.controller.ts`: the staff console (01 §5.7): the lists, one delivery with both snapshots, and the actions.

Paying an order (`changeOrderStatus` `pay`) creates its `staff_maxim` delivery. The registry isn't called yet: the `book-delivery` and `refresh-deliveries` jobs, `POST /api/webhooks/grabexpress`, claims and rebooking come with the GrabExpress phase.

**B8** (automatic booking, 03 §3.3 to §3.8): paying an order creates its delivery with `DELIVERY_PROVIDER` (the test courier by default). An automated one gets a `book-delivery` job in the payment's transaction; `delivery-jobs.ts` has the job (`bookDelivery`: the claim, `book`, retry with backoff, staff after 3 tries or an unclear or interrupted booking) and `refreshDeliveries` (every minute, forward only, a step at a time, and staff for one whose job is gone). Staff's **Book it by hand instead** (`rebook`) ends a courier's delivery that needs staff and opens a `staff_maxim` one. The GrabExpress webhook and its wiring are still to come.
