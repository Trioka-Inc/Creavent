# Creavent prototype: payments and delivery

**Status:** draft spec, waiting for founder review together with 00 to 04.

Last updated: 2026-12-01 (§3.8 the test courier and automatic booking, B8; §2 rewritten for Maya Checkout in B5)

This file covers F6 (payment in test mode), F7 (delivery), and the alert half of F8 (`00-overview.md` §3). It uses the canonical names of `00-overview.md` §4. The tables, status-change functions and endpoints it uses are defined in `01-data-and-api.md`, and this file uses 01's names. §11 lists what this file raised about 00.

**How claims are marked:**
- `[MY-3]` and similar point to the source list in §14. Every external page in it was read on 2026-11-29.
- `file:line` points to this repo as copied at `b4ace78`.
- **(inferred)** means a conclusion, not something a page states.
- **not found** means the docs read for this file don't say.

## Contents

1. [Summary](#1-summary)
2. [Payment in test mode (Maya Checkout)](#2-payment-in-test-mode-maya-checkout)
3. [The delivery provider interface](#3-the-delivery-provider-interface)
4. [staff_maxim](#4-staff_maxim)
5. [maxim_web: on hold](#5-maxim_web-on-hold)
6. [maxim_business (reserved)](#6-maxim_business-reserved)
7. [grabexpress (sandbox)](#7-grabexpress-sandbox)
8. [Vendor order alerts and emails (F8)](#8-vendor-order-alerts-and-emails-f8)
9. [Secrets and config](#9-secrets-and-config)
10. [Testing](#10-testing)
11. [Issues with 00-overview](#11-issues-with-00-overview)
12. [Unknowns](#12-unknowns)
13. [What needs a person to contact Maya, Grab or Maxim](#13-what-needs-a-person-to-contact-maya-grab-or-maxim)
14. [Sources](#14-sources)

## 1. Summary

- **Payment (Maya Checkout, sandbox, decided 2026-11-29):** after the vendor accepts, the consumer taps Pay, which creates a Maya checkout for the order's total and sends them to Maya's hosted page. With Maya's shared sandbox keys, webhooks can't be relied on, so the main path is asking Maya (`GET /payments/v1/payments/{id}`) on the way back, every minute from the worker, and at `pay_by`; the webhook is a bonus with the same handling. A failed or cancelled checkout is final at Maya, so **Try again** makes a new one before `pay_by`. The timer is ours (00 §4, payment window): `pay_by` is acceptance plus `ORDER_PAY_MINUTES` (10), moved once by `ORDER_PAY_EXTENSION_MINUTES` (5) in its final minute. At `pay_by` (plus 2 minutes) the worker cancels the checkout at Maya and marks the order `payment_expired`, never while Maya is still confirming a payment: then it keeps the hold and the page shows "Confirming payment…" (§2.5).
- **Test mode only:** the API and the worker refuse to start unless `PAYMENTS_MODE=test` and the Maya API host is exactly `pg-sandbox.paymaya.com`, because Maya's sandbox and production keys look alike. A payment page outside Maya's sandbox hosts is refused, and webhooks verify only against Maya's sandbox signing keys (§2.7).
- **Delivery:** one `DeliveryProvider` interface. `test_courier` (B8, the default) books and moves on its own, so a paid order reaches delivered with nobody at Creavent touching it (§3.8). `staff_maxim` is manual: staff book it in the Maxim app from a console, and it is also the fallback when a courier needs a person (§3.6). `grabexpress` runs against Grab's sandbox. `maxim_business` is an enum value and an interface stub only (00 §4). `maxim_web` is not built.
- **Never double-book:** at most one active delivery row per order (00 §4), a compare-and-set claim before any booking call, a pg-boss `exclusive` queue per delivery, and a rule that an interrupted or unclear booking goes to `needs_staff` and is never retried blindly.
- **Alerts:** the vendor inbox polls every 5 seconds while the page is visible, with a full-screen new-order alert, a title badge and a sound. Emails go out at every step. This is a shortcut. The upgrade is web push.

## 2. Payment in test mode (Maya Checkout)

The founders chose Maya over PayMongo on 2026-11-29 ("dont use paymongo make use of this: https://developers.maya.ph"). The prototype uses **Maya Checkout**, Maya's hosted payment page, in its **sandbox only**, with Maya's published shared sandbox keys (**Sandbox Party 2**) [MY-1]. Built in B5: `apps/api/src/order-payments/`.

**What shared sandbox keys mean** (from live calls on 2026-11-29, partly **(inferred)**):
- Maya publishes five "Sandbox Party" key pairs for Checkout: "These sandbox credentials are for public use, and other users might be using them simultaneously" [MY-1]. No account or sign-up is needed.
- Anyone with the shared secret key can read our payments by id or reference. So we send no buyer, an unguessable reference (a UUID), and ids only in `metadata` (§2.2).
- Webhooks are per merchant, and each event name had one URL on every party. Party 1 already sends `PAYMENT_*` events to strangers' servers; Party 2 had no webhooks on 2026-11-29. Anyone can replace ours. So **asking Maya is the main path, and webhooks are a bonus** (§2.4).
- No Maya Manager login comes with shared keys: no dashboard, no webhook replay, no void or refund.
- Private sandbox keys need a Maya Business Manager account (KYC) or Maya Manager 1.0 through business.signup@maya.ph (about 1 week) [MY-22, MY-23]. A founder decision, not needed to build (§13).

### 2.1 The flow

```
Vendor taps Accept
  └─ API, one transaction: order placed → accepted, pay_by = now + ORDER_PAY_MINUTES,
     order_payments row (pending, amount = total), email order_accepted. No Maya call
Consumer opens the order page → "Pay ₱1,290.00" → POST /api/orders/:id/pay
  ├─ no checkout yet, or the last one is final at Maya (failed, cancelled, expired):
  │    POST /checkout/v1/checkouts (public key) → checkoutId, redirectUrl, stored
  ├─ a checkout Maya still takes payment on: the same redirectUrl
  └─ the browser goes to Maya's hosted page (redirectUrl)
     in the final minute, once: "Need 5 more minutes?" → POST /api/orders/:id/extend-payment
     → pay_by + ORDER_PAY_EXTENSION_MINUTES, pay_extended_at (01 §5.4). No Maya call
Maya's hosted page: consumer pays (test card, Maya Wallet test account, Google Pay test)
  └─ Maya redirects to /orders/:id?payment=success|failure|cancel
       → "Checking your payment…" → POST /api/orders/:id/payment/check every 5 s, up to 2 min
         → GET /payments/v1/payments/{checkoutId} (secret key) → applied (§2.4.4)
Learning the result, all through one function (applyMayaPayment):
  ├─ the consumer's check (above)
  ├─ the worker, every minute: open checkouts nobody checked for a minute
  └─ the webhook, when Maya sends one to us: POST /api/webhooks/maya
PAYMENT_SUCCESS (amount and currency match) → order accepted → paid, payment paid, emails
PAYMENT_FAILED, AUTH_FAILED, PAYMENT_CANCELLED, PAYMENT_EXPIRED → payment failed
  └─ "Try again" until pay_by: a new checkout with a new reference
pay_by (+ 2-minute grace) passes, not paid
  ├─ Worker: POST /payments/v1/payments/{id}/cancel → order accepted → payment_expired
  └─ Cancel refused → GET the payment: paid → paid; in progress → keep the hold,
       "Confirming payment…", try again next run; final → payment_expired (§2.5)
```

**Why the checkout is made on Pay, not at accept:** "Try again" has to make a checkout on demand anyway, because a failed one is final at Maya (§2.3). Making the first one the same way means one path, no `create-checkout` job, no "Preparing payment" state, the vendor's accept never waits on Maya, and consumers who never pay leave no checkouts on the shared merchant. If Maya is down, Pay answers 503 and the consumer taps again; the order still ends at `pay_by`.

### 2.2 Creating a checkout

`POST https://pg-sandbox.paymaya.com/checkout/v1/checkouts` [MY-5]:
- Auth: HTTP Basic with the **public** key as the username and an empty password: `Authorization: Basic base64(pk-...:)` [MY-4, MY-5].
- Response 200: `{ checkoutId, redirectUrl }`. "Receive `checkoutId` (the `paymentId`)" [MY-6]: the checkout id is also the payment id for every later call.

| Field | Value | Source |
|---|---|---|
| `totalAmount` | `{ value: "1315.00", currency: "PHP" }`: `orders.total` in **pesos**, as a 2-decimal string (not centavos) | `minimum: 0.01`, `maximum: 9999999` [MY-5]. Strings such as `"1.50"` were accepted on 2026-11-29 and read back as `"1.5"` |
| `items[]` | One per `order_items` row: `name` = `name_snapshot`, `quantity` (a numeric string), `amount.value` = `unit_price`, `totalAmount.value` = `line_total`. Plus `{ name: "Delivery", quantity: "1", ... }` when the fee is above 0 | Shown on the hosted page [MY-5]. Whether Maya checks that items add up: **not found**, so the client checks it before sending |
| `requestReferenceNumber` | A **fresh UUID per checkout**, stored on `order_payments.provider_reference` before the call | 1 to 36 characters, "strongly advised" unique [MY-5]. Not `ORD-0001`: other key holders can read payments by reference |
| `redirectUrl` | `success`, `failure`, `cancel`: `${WEB_URL}/orders/<id>?payment=success` (and `failure`, `cancel`) | [MY-5]. "Do not rely on redirect URLs" [MY-9]: they only make the page check |
| `metadata` | `{ orderPaymentId }` | Custom keys are kept, but not documented [MY-5]. Our own row maps the checkout id to the order |
| `buyer` | **not sent** | Optional when Kount is off [MY-5]. Shared keys expose it |
| expiry | **no field exists** | "Checkout sessions are valid for 1 hour" [MY-6], fixed. Our 10 + 5 minute window fits inside, and we cancel at `pay_by` (§2.5) |

**Money.** `numeric(10,2)` and `Prisma.Decimal` throughout. Before the request, the client checks that every amount has 2 decimals, each item total is its price times its quantity, and the items add up to the total; otherwise it throws and sends nothing.

**No idempotency key.** Maya documents none for Checkout, and a repeated `requestReferenceNumber` made a second checkout on 2026-11-29. So:
1. Pay sets a new UUID on `provider_reference` (and clears the old checkout fields) with a compare-and-set on the attempt it read, so two taps make one checkout.
2. It calls create, then stores `provider_checkout_id` and `checkout_url` where the reference is still the one it set and the payment is still `pending`.
3. A create that timed out or crashed leaves a reference with no checkout. The next Pay first calls `GET /payments/v1/payment-rrns/{rrn}` (secret key, an array, 404 when none) [MY-12] and cancels any open checkout it finds, so no stray checkout stays payable, then starts over with a new reference. This is Maya's advice for timeouts: check by reference before retrying [MY-30].
4. If the order was canceled or ran out of time while Maya answered, the store matches nothing: the new checkout is cancelled at once, and Pay answers 409.

**Second guard (live mode).** The `redirectUrl` is stored as returned, never built. It must be `https` on a sandbox payment host, `payments-web-sandbox.maya.ph` (what the sandbox answers) or `payments-web-sandbox.paymaya.com` (the documented one) [MY-2]. Anything else throws, and nothing is stored (§2.7).

Pay answers 503 "We couldn't reach Maya, our test payment provider. Try again in a moment." on any Maya error or timeout (10 seconds, our choice). Without keys it answers 503 "Payments aren't set up here yet" before it stores a reference, so the order still ends at `pay_by`.

### 2.3 The consumer pays, and Try again

- The order page shows **Pay ₱1,330** with the plain countdown (mm:ss to the server's `pay_by`) and "Items go back to the booth at 7:15 PM" (00 §4, 02 P7). In its final minute it offers the one extension (01 §5.4). The extension needs no Maya call: a checkout lives an hour from its creation, and creation is after acceptance.
- **Pay** calls `POST /api/orders/:id/pay` (01 §5.4) and opens the answer's `checkoutUrl` in the same tab. If a checkout exists, Pay first asks Maya for it (§2.4.6), even one held as failed: open (`PENDING_TOKEN`, `PENDING_PAYMENT`) gives the same URL; in progress answers 409 "Your payment is being confirmed"; paid applies it and answers 409; final makes a new one.
- **A failed or cancelled attempt is final at Maya.** `PAYMENT_FAILED`, `AUTH_FAILED`, `PAYMENT_CANCELLED` (the consumer pressed **Back to Merchant**) and `PAYMENT_EXPIRED` end that checkout: "customers must recreate the request" [MY-9]. Whether the hosted page offers its own retry: **not found**. So the payment goes `failed` (01 §3.3), the order stays `accepted`, and the page says "Your payment didn't go through. Nothing was charged. You can try again until 7:15 PM." with **Try again**, which makes a new checkout with a new reference (`failed` → `pending`). It is offered only once Maya has said the old checkout is final, and only before `pay_by`.
- **After paying,** Maya redirects back. The page says "Checking your payment…" and asks the API to check every 5 seconds for 2 minutes; after 1 minute it adds "This is taking longer than usual. We'll email you when it's confirmed." The `?payment=` parameter is dropped from the address at once, so a reload doesn't check again.

### 2.4 Learning the result

Three callers, one function, `applyMayaPayment` (01 §3.3): the consumer's check, the every-minute job, and the webhook. Maya's own rule is "Always wait for webhook events before updating your order system" [MY-9]. With shared keys we can't count on receiving them (§2 above), so a `PAYMENT_SUCCESS` read with the secret key from `GET /payments/v1/payments/{id}` counts the same as the webhook: it is the same object the webhook carries [MY-7] **(proposed)**.

#### 2.4.1 Webhook registration

- **URL:** `https://<public web host>/api/webhooks/maya`. "Must use SSL (https) on port 443", "Must return a `200 OK`" [MY-7]. Through the web app's `/api/*` forward to the API (`docs/architecture.md:38`).
- **How:** with shared keys only the API is possible: `POST /payments/v1/webhooks` with `{ name, callbackUrl }`, secret key, one call per event name [MY-14]. List with `GET /payments/v1/webhooks` (404 `PY0038` when there are none).
- **Events:** `PAYMENT_SUCCESS`, `PAYMENT_FAILED`, `PAYMENT_EXPIRED`, `PAYMENT_CANCELLED`. Not the legacy `CHECKOUT_*` ones [MY-7].
- **The script:** `pnpm --filter @creavent/api maya:webhooks register https://<web host>/api/webhooks/maya` (`apps/api/src/maya-webhooks.ts`). It lists the merchant's webhooks, skips an event already registered to our URL, creates the missing ones, and reports an event registered to another URL as taken. It **never deletes or replaces** a webhook, ours or another user's. `list` prints the event names only, never other users' URLs. Run it once per deploy, with the deployed host (the orchestrator does this; nobody registers a URL from a laptop).
- **Locally:** Maya can't reach localhost, so local runs rely on the check (§2.4.6). That is the main path anyway.
- **One URL per event name per merchant** is **(inferred)** (Maya's WooCommerce plugin deletes the existing one first [MY-34]). What a second `POST` with the same name does: **not found**.

#### 2.4.2 Checking the signature (exact scheme)

From "Webhook Security" [MY-8]. There is no shared secret and no event id.
- `X-Maya-Webhook-Signature`: `nonce=<hex>,v1=<hex RSA-SHA256 signature>`. Split on `,`, then each part on the first `=`.
- `X-Maya-Webhook-Timestamp`: Unix time in **milliseconds**. "The value may change when Maya retries the webhook."

Steps (`verifyMayaWebhook` in `apps/api/src/order-payments/maya-webhook.ts`):
1. The body as parsed JSON (Maya signs the parsed object, not the raw bytes, so Nest's JSON parser is fine and `rawBody` is not needed).
2. Refuse a timestamp more than 5 minutes from now, either way (Maya's sample tolerance). **The timestamp is not part of what Maya signs**, so a captured webhook can be sent again with a fresh one and still verify. That is why the body is never applied: a webhook only prompts a read of the payment from Maya (§2.4.4).
3. Flatten the payload to `key=value` strings: dotted keys for nested objects, indexes for arrays, skipping null, undefined, empty strings, empty arrays and empty objects. Sort them, join with `&`, append `&nonce=<nonce>`. Our flatten gives exactly Maya's documented string for its example payload (unit-tested).
4. Verify `v1` with RSA-SHA256 against **sandbox key 1, then sandbox key 2**. Either passes. Only the two sandbox keys are loaded (constants in code, from [MY-8]), so a production-signed webhook fails: one more live-mode guard.
5. Otherwise answer `401` and log the reason.

- **Unproven on a real webhook.** Maya's own example signature verifies against none of its four published keys, so tests sign with key pairs they make themselves. The number rendering risk (`1.50` parses to `1.5`) is **(inferred)**. The first real sandbox webhook settles both (§10.6).
- **IP allowlist** (sandbox `13.229.160.234`, `3.1.199.75` [MY-8]): logged only. Behind the forward the socket address isn't Maya's, and a forwarded header can be spoofed **(inferred)**. The signature is the gate.

#### 2.4.3 The payload

"Webhook requests from Maya contain a JSON payload equal to the successful response of the GET Payment endpoint" [MY-7]: `{ id, isPaid, status, amount, currency, fundSource: { type, ... }, requestReferenceNumber, ... }` [MY-10]. The event is `status`. `amount` is a string in the sandbox's answers and a number in the schema and the signature example: both are read. `fundSource.type` (`card`, `paymaya`, ...) is stored as `order_payments.method`.

#### 2.4.4 Processing and idempotency

`applyMayaPayment(tx, outbox, { paymentId, maya })`, in one transaction:
1. If `maya.id` isn't the payment's current `provider_checkout_id`, nothing changes: it is an attempt "Try again" replaced, which ended final and can never turn paid.
2. Store `provider_status` and `checked_at`.
3. `PAYMENT_SUCCESS`: check `isPaid` is `true` (the field is required in what we read), `currency` is the payment's (`PHP`), and the amount equals `order_payments.amount` as Decimals. On a mismatch: don't mark paid, log an error, and send staff one `staff_alert` (reason `payment_problem`) for that checkout. Otherwise `pending|failed|expired → paid` with `paid_at` and `method`, guarded on the status:
   - the order is `accepted`: `changeOrderStatus` `pay` (`accepted → paid`, `paid_at`, emails `order_paid` to both sides). B6 adds the delivery row to `pay`'s side effects.
   - the order is no longer `accepted` (canceled, or `payment_expired`): a **late payment** (00 §4). The payment is `paid`, the order stays, and staff get `staff_alert` (reason `late_payment`) to record a refund (§2.8).
4. A final failure (`PAYMENT_FAILED`, `AUTH_FAILED`, `PAYMENT_CANCELLED`, `PAYMENT_EXPIRED`, `PAYMENT_INVALID`, `ACCOUNT_ABUSE`): `pending → failed` (§2.3).
5. Anything else (`PENDING_*`, authenticating, processing, or a status we don't know): only the status is kept. The consumer's view reads authenticating and processing as `inProgress`: no Pay, "Confirming payment…", items held. So does a `PAYMENT_SUCCESS` whose amount didn't match, while staff look at it.

**The webhook** (`POST /api/webhooks/maya`, public, no session guard):
1. Signature and timestamp (§2.4.2): `401` when wrong or missing. `400` when the body has no `id` and `status`.
2. Find the payment by `provider_checkout_id`. With shared keys every Party 2 user's payments reach a registered URL: **not ours, nothing read or stored**, `200`.
3. Ours: **read the payment from Maya** (`GET /payments/v1/payments/{id}`, secret key, §2.4.6). The body is never applied: Maya doesn't sign the timestamp, so a signed body can be replayed later (§2.4.2), and a read gives Maya's view now, the same as the check and the job.
4. In one transaction: insert `payment_webhook_events` with `provider_event_id = <id>:<status Maya gave when read>` (Maya says to deduplicate by payment `id` and `status`, not the timestamp [MY-8]) and skip on conflict; then `applyMayaPayment` with what was read, and `processed_at`. A repeat changes nothing.
5. `200 { received: true }`. Maya unreachable is a `503`, and any other error a `500`; Maya retries both.

One read and one short transaction, well inside Maya's "within 5 seconds" [MY-7].

#### 2.4.5 Retries

On any non-2xx or a timeout, Maya tries "up to four (4) times total, including the initial attempt": at once, then 5, 15 and 45 minutes after the previous failure. Then "no further retries will be made" [MY-7, MY-20]. No dashboard replay with shared keys. The check and the job cover what is missed.

#### 2.4.6 On-demand check (the main path with shared keys)

`GET https://pg-sandbox.paymaya.com/payments/v1/payments/{checkoutId}`, **secret key** [MY-10]. (The public-key `/status` endpoint gives the status only, without the amount, so it isn't used.) Status values and what they mean for us [MY-9, MY-10]:

| Maya status | Meaning [MY-9] | Our handling (`mayaOutcome`) |
|---|---|---|
| `PENDING_TOKEN`, `PENDING_PAYMENT` | Created, or "customer is in the process of paying" | Open: Pay reuses the URL |
| `FOR_AUTHENTICATION`, `AUTHENTICATING`, `AUTH_SUCCESS`, `AUTH_NOT_ENROLLED` **(inferred)**, `PAYMENT_PROCESSING` | 3DS or processing, "no webhook event" | In progress: items held, no Pay, no cancel |
| `PAYMENT_SUCCESS` | "Payment confirmed" | Paid, after the amount check |
| `PAYMENT_FAILED`, `AUTH_FAILED`, `PAYMENT_CANCELLED`, `PAYMENT_EXPIRED` | Final | Attempt over (`failed`) |
| `PAYMENT_INVALID`, `ACCOUNT_ABUSE` | Not described | Attempt over **(inferred)** |
| Anything else (`AUTHORIZED`, `VOIDED`, a new status) | Hold and capture, after-sales, or unknown | In progress: never release items on a status we don't know |

Who asks:
- **The consumer** (`POST /api/orders/:id/payment/check`, 01 §5.4): own order, `accepted`, with a checkout. The page asks every 5 seconds; the API refuses (`429`) a check within 4 seconds of the last one (`order_payments.checked_at`, a compare-and-set), under the page's 5 because a check moves `checked_at` to when Maya answered. A Maya error is logged, not shown: the page keeps refreshing.
- **The worker**, every minute (01 §6): `pending` payments of `accepted` orders with a checkout, not checked for a minute, oldest first, at most 50. This catches a consumer who paid and never came back. It also ends stray checkouts of orders that ended without Maya being told (§2.5).
- **Pay** and **cancels**, before they act (§2.3, §2.5).

### 2.5 Expiry and cancel

`endCheckout(paymentId)` ends the current checkout at Maya before an accepted order is canceled or runs out of time, so it can't be paid afterwards:
1. Already `paid`: answers paid. `expired` or `refunded`: ended, no call. `failed` is final at Maya, but it is read once more: a payment that went through after all is kept (paid, or a late payment with its staff alert if the order already ended), anything else is ended.
2. No checkout yet: ended. A reference without a checkout first gets the stray lookup of §2.2.
3. `POST /payments/v1/payments/{id}/cancel`, secret key [MY-13]: "Cancel a transaction (before it is authenticated or paid)" [MY-6]. On an unpaid checkout: `200`, status `PAYMENT_CANCELLED`. Ended.
4. `400` (for example `PY0010`, already ended, paid, or in progress): `GET` the payment and apply it (§2.4.4). Paid: answers paid. Paid at Maya but with an amount or currency that doesn't match: ended (staff were alerted when it was first read, so the items aren't held for good). In progress: answers in progress. Final: ended. Whether cancel is refused during `FOR_AUTHENTICATION` or `PAYMENT_PROCESSING` is **not tested** (it needs a real 3DS attempt) and assumed from Maya's wording **(inferred)**.

Who uses it:
- **The `pay_by` job** (01 §6): `accepted` orders with `pay_by` more than 2 minutes ago (`PAY_GRACE_MS`). Ended: `changeOrderStatus` `expire_payment` (the payment `expired`, the order `payment_expired`, emails to both sides). Paid: the order is paid (the webhook may be late). In progress: the items stay held, the page and the vendor's card say "Confirming payment", and the next run tries again. Maya ends an attempt "15 mins from Authentication start" [MY-5], so this resolves within about 15 minutes **(inferred)**.
- **The consumer's and the vendor's cancel** of an accepted order (01 §5.4, §5.5), before the cancel's transaction. Paid: refused, "Your payment went through, so this order can't be canceled here. Email us at …" (the consumer) or "The customer just paid, so this order can't be canceled" (the vendor). In progress: refused, try again in a few minutes. Maya unreachable: `503`, nothing canceled.
- **System cancels** (event hidden or canceled, vendor suspended, slot ended) run inside other transactions and don't call Maya. The every-minute job then cancels the checkout of any payment that is `expired` while its checkout isn't final at Maya; if Maya refuses (paid or in progress), it reads and applies the payment, so a payment that got through in that minute is a late payment (§2.4.4). The same sweep ends a checkout made by a Pay that raced a person's cancel.

A `PAYMENT_CANCELLED` webhook after our own cancel, and Maya's `PAYMENT_EXPIRED` after the hour, find the payment already `expired`: no change.

### 2.6 Test mode

**Keys:** `MAYA_PUBLIC_KEY` and `MAYA_SECRET_KEY` hold Sandbox Party 2's published keys [MY-1]. They are public test keys, but they are config: in `apps/api/.env` locally and in the deployed environment, as placeholders only in `apps/api/.env.example`, never in code. Unset keys are allowed (the app starts, Pay answers 503).

**How to simulate each outcome** [MY-1, MY-15]:

| Outcome | How |
|---|---|
| Success, no 3DS | Mastercard `5123456789012346` or Visa `4123450131000508`, expiry 12/2030, CVV `111` |
| Success with 3DS | Visa `4123450131001381`, CVV `123`, password `mctest1` |
| Declined | Visa `4917610000000000`, CVV `888` (`PY0105` insufficient funds) |
| Maya Wallet | "Maya" under QR and e-Wallets, then Login to Pay: `+639900100900`, password `Password@1`, OTP `123456`. Insufficient balance: `+639900100916` |
| Cancel | **Back to Merchant** on the hosted page |
| Expiry | Leave it: our cancel at `pay_by` ends it (Maya's own is 1 hour) |

The full card list is on [MY-16]. "Only Maya Wallet is supported in Sandbox" among e-wallets [MY-15].

- **The hosted page has a reCAPTCHA** on its card form (seen 2026-11-29). Automated tests never touch the hosted page: they use a fake Maya (§10.1). A real sandbox payment is a person's manual check (§10.6), and nobody solves or skips a CAPTCHA by tool.
- **QR Ph** was not shown on the sandbox page, and needs a sandbox Maya app from a Relationship Manager [MY-15]. Whether a real banking app scanning a sandbox QR moves money: **not found**. We can't hide methods (the create schema has no field for it).
- **Google Pay** appeared on the sandbox page. "You can use Google Pay test environment with our Sandbox environment" [MY-29], but not said for the hosted page. Testers don't use it with a real card until that is answered (§12).
- **The banner:** every pay state of the order page shows "Test mode: no real money moves. Pay with Maya's test cards or test wallet. Never scan a payment QR code with a real banking app, and don't use Google Pay with a real card." The accepted and paid emails carry the same line.

### 2.7 Refusing live keys

Maya's sandbox and production keys look alike (`pk-...`, `sk-...`) [MY-1, MY-4], so a key prefix proves nothing. The guard pins the sandbox host instead (`assertPaymentsTestMode` in `apps/api/src/config.ts`, run first thing by the API's `main.ts` and the worker, through `assertOrderConfig`):
1. `PAYMENTS_MODE` must be `test`.
2. `MAYA_API_BASE` (optional, default `https://pg-sandbox.paymaya.com`) must be exactly that origin: `https`, host `pg-sandbox.paymaya.com`, no path, user or port. Maya's production hosts `pg.maya.ph` and `pg.paymaya.com` are refused by name [MY-2]. **The one exception**, outside production only (`NODE_ENV` not `production`), is plain `http` on `localhost` or `127.0.0.1`, for the end-to-end test's local fake Maya (§10.1): a loopback address can't reach Maya's production.
3. Keys, when set, must look like Maya keys: `^pk-[A-Za-z0-9]+$` and `^sk-[A-Za-z0-9]+$`.

**Defence in depth:**
- the client runs the same guard before every request
- a `redirectUrl` outside the sandbox payment hosts is refused and never stored (§2.2)
- webhooks verify only against the two sandbox signing keys (§2.4.2)
- a production key used against the sandbox host can't move money: "Live cards will also not work on Sandbox" [MY-5] **(inferred)** for keys

### 2.8 What is simulated

**Refunds** (00 §3 lists refunds as not in the prototype; 00 §4 makes `refunded` a staff record only):
- When a paid order fails, or a late payment arrives (§2.4.4), staff handle the refund outside the prototype (in test mode no money moved), then record it with 01's `refund` action (built with the staff console in B6).
- **No call to Maya's void or refund API.** For later: voids are "on the same day before midnight" (GMT+8), full amount only; refunds from the next day up to 180 days, partial allowed; both need Maya to enable them through a Relationship Manager [MY-17]. The paths are not in the current reference; Maya's own plugin uses `POST /payments/v1/payments/{id}/voids` and `/refunds` [MY-34]. Not possible with shared keys.

**Commission bookkeeping (F10):**
- The rate and amount are written on the order at placement by 01's rules (00 §4: rate × subtotal, rounded half up) and never change on payment.
- The vendor's order page shows "Goods", "Creavent fee (10%)" and "You'd receive", with "Test mode. Nothing is paid out."
- Recording a refund leaves the commission numbers as they are. Reports count commission only for `completed` orders **(proposed)**.

## 3. The delivery provider interface

### 3.1 Types

```ts
// apps/api/src/deliveries/provider.ts
import type { DeliveryProvider as ProviderName, DeliveryStatus } from '../generated/prisma/client.js';

export type Place = {
  name: string;            // pickup: the shop name; dropoff: the recipient's name
  contactName: string;     // pickup: the vendor's name; dropoff: the recipient's name
  phone: string;           // stored as +639000000000 (packages/shared/src/onboarding.ts:9-15)
  addressLine: string;
  barangay: string | null;
  city: string;
  latitude: number;        // numeric(9,6), so 6 decimals
  longitude: number;
  note: string;            // the driver note (§4.2)
};

export type DeliveryJob = {
  deliveryId: string;
  orderReference: string;  // ORD-0001
  attempt: number;         // deliveries.attempts after the claim
  pickup: Place;
  dropoff: Place;
  items: { name: string; quantity: number }[];
  goodsValue: string;      // the subtotal, "1250.00"
};

export type QuoteInput = Pick<DeliveryJob, 'pickup' | 'dropoff' | 'items' | 'goodsValue'>;
export type Quote = { amount: string; currency: 'PHP' };

// What a provider reports. The worker maps it onto the deliveries row (§3.2).
export type ProviderUpdate = {
  status: DeliveryStatus | null;  // null: no change (for example an unknown provider status)
  externalRef?: string;
  fareAmount?: string;
  riderName?: string | null;
  riderPhone?: string | null;
  vehiclePlate?: string | null;
  trackingUrl?: string | null;
  error?: string;
  providerStatus?: string;        // the provider's own word, kept in delivery_events.payload
  providerEventId?: string;       // delivery_events.provider_event_id, for webhooks and refreshes (§3.7)
  raw: unknown;                   // stored in delivery_events.payload
};

export type BookResult =
  | { outcome: 'booked'; update: ProviderUpdate }
  | { outcome: 'retry'; error: string; raw?: unknown }        // the provider confirmed nothing was created
  | { outcome: 'needs_staff'; error: string; raw?: unknown }; // permanent error, or the outcome is unclear

export interface DeliveryProvider {
  readonly name: ProviderName;
  // true: staff book it in the console (§4). The worker never calls book, refresh or cancel.
  readonly manual: boolean;
  quote(input: QuoteInput): Promise<Quote>;
  book(job: DeliveryJob): Promise<BookResult>;
  refresh(externalRef: string): Promise<ProviderUpdate>;
  cancel(externalRef: string): Promise<{ canceled: true } | { canceled: false; reason: string }>;
}
```

- **Registry:** `providers: Record<ProviderName, DeliveryProvider>`, chosen by `DELIVERY_PROVIDER` when a delivery is created, or by staff when rebooking (01 §5.7).
- `staff_maxim` has `manual: true`. Its `quote` returns the distance formula's fee for the pickup and dropoff pins, `computeDeliveryFee` (01 §5.8; 00 §4, Delivery fee; §9). The order stores it with `delivery_fee_basis = formula`. Its other methods throw `Error('staff_maxim is booked by staff')`, and a test proves they're never called (§10.4).
- `maxim_business` is a stub whose methods all throw `Error('maxim_business is reserved and not built yet')` (00 §4: an interface stub only, §6).
- `test_courier` has `manual: false`: it plays the courier's part in the prototype, through the same pipeline a real courier will use (§3.8).
- **Injection:** tests replace providers the way `STORAGE` is replaced (`apps/api/test/integration/app.ts:27-30`, `apps/api/src/files/files.module.ts:19`). Worker functions take their dependencies as arguments, like `deliverEmail(prisma, sender, id)` (`apps/api/src/notifications/deliver-email.ts:7-11`).

### 3.2 How results map onto `deliveries`

| `deliveries` column (00 §4) | Set when | From |
|---|---|---|
| `order_id` | Created in `changeOrderStatus` `pay` (01 §3.2), or by a rebook (01 §5.7) | The order. At most one active row per order (§3.5) |
| `provider` | Created | `DELIVERY_PROVIDER` at that moment, or the provider staff chose when rebooking. It never changes: rebooking makes a new row (00 §4, §3.6) |
| `status` | Every change, forward only (below) | Provider update, or a staff action |
| `external_ref` | `booked` | Grab `deliveryID`, or the Maxim booking reference typed by staff |
| `quote_amount` | Created | `orders.delivery_fee` (the quote the consumer paid) |
| `fare_amount` | `booked`, updated later if the provider reports a new one | Grab `quote.amount` in the create response, or the fare typed by staff. Troika pays any difference from `quote_amount` (00 §4, "Creavent (Troika) pays the courier") |
| `rider_name`, `rider_phone`, `vehicle_plate` | `rider_assigned` and later | Grab `driver.*` or `courier.*`, or staff |
| `tracking_url` | When the provider gives one | Grab `trackURL` or `trackingURL`. Always null for `staff_maxim` (a tracking link for the recipient is **not found** for Maxim, research §2) |
| `attempts` | Each claim by the `book-delivery` job (§3.4) | +1 |
| `claimed_by_user_id`, `claimed_at` | A staff member takes the delivery (§4.4) | The staff member, now() (00 §4) |
| `last_error` | Each failed attempt or handoff | `BookResult.error`, `ProviderUpdate.error` |
| `booked_at` | First move to `booked` | now() |
| `delivered_at` | Move to `delivered` | now() |

**Status rules** (00 §4: API providers go `pending → booking → booked → rider_assigned → picked_up → delivered`, and a failure at any active step goes to `needs_staff`; `staff_maxim` goes `pending → needs_staff`, and staff move it on; from `needs_staff`, staff move it forward or end it as `failed` or `canceled`, and `canceled` only before `picked_up`):
- **Forward only.** Each status has a rank (`pending` 0, `booking` 1, `booked` 2, `rider_assigned` 3, `picked_up` 4, `delivered` 5). A provider update with an equal or lower rank only refreshes the rider and tracking fields. This handles late or out-of-order webhooks.
- `needs_staff`, `canceled` and `failed` are set by the rules in §3.6 and §4.4, never by rank.
- `delivered` also moves the order `paid → completed` in the same transaction (01's status function), with emails.

### 3.3 Where each step runs

| Step | Runs in | Why |
|---|---|---|
| `quote` | API, during the consumer's basket or checkout request, 8-second timeout | The consumer waits for a price. A failure shows "We couldn't get a delivery price. Try again." Nothing is stored until the order is placed |
| Create the delivery | API or worker, inside the transaction of the payment's `pay` (`applyMayaPayment`, 01 §3.3) | Same transaction as the payment, so a paid order always has a delivery |
| `book` | Worker, job `book-delivery` | Provider calls stay off user requests (`docs/architecture.md:39`, `apps/api/src/worker.ts:1`) |
| `refresh` | Worker, scheduled job `refresh-deliveries`, every minute | Catches missed webhooks. Needed locally, where Grab can't reach us (inferred, as with Maya, §2.4.1) |
| `cancel` | API, during the staff action (§3.6, §4.4) | Staff need the answer to decide the next step |
| Webhooks | API, `POST /api/webhooks/grabexpress` (§7.5) | Grab calls us |

Creating the delivery:
- **Manual provider:** status `pending`, then at once `needs_staff` (00 §4, 01's `hand_to_staff`), with a `staff_alert` (reason `to_book`) to staff (`STAFF_ALERT_EMAILS`, §8.2). No job.
- **Automated provider** (`test_courier`, `grabexpress`): status `pending`, plus `boss.send(BOOK_DELIVERY_QUEUE, { deliveryId }, { db: fromPrisma(tx), singletonKey: deliveryId })` in the same transaction, the same pattern as `outbox.service.ts:26-30`. As built (B8): `OutboxService.sendJob(tx, queue, data, options)`, next to the email's `queue`, so the payment's callers pass nothing new. No staff alert.

### 3.4 Queues, retries and backoff

New queue names go in `apps/api/src/notifications/boss.service.ts:4-12`, with `createQueue` calls after line 41. Handlers and schedules go in `apps/api/src/worker.ts`, after the pattern at lines 30-41.

| Queue | Options | Handler |
|---|---|---|
| `create-checkout` | Not used: the consumer's Pay makes the Maya checkout in the request (§2.1) | §2.2 |
| `expire-checkout` | Not used: 01 runs `pay_by` in its every-minute `expire-orders` job (01 §6), which calls `endCheckout` (§2.5) and tries again on its next run | §2.5 |
| `book-delivery` | `policy: 'exclusive'`, `retryLimit: 5, retryDelay: 20, retryBackoff: true, retryDelayMax: 300, expireInSeconds: 120` | Below |
| `refresh-deliveries` | Default options. `boss.schedule(..., '* * * * *')` | Below |
| `cancel-stray-delivery` | Default options | §7.5 |

pg-boss meanings [PB-1, PB-2]:
- `retryLimit` is the "Number of retries to complete a job".
- `retryBackoff` "Enables exponential backoff retries based on retryDelay".
- `retryDelayMax` caps the delay.
- `expireInSeconds` is how long a job "may be in active state before being retried or failed".
- `exclusive` "Only allows 1 job to be queued or active. Can be extended with `singletonKey`".
- `send` "resolves to `null`" when the policy turns a job away.
- A thrown error calls `fail()` and makes the job "available for retry" [PB-3].

pgboss.io documents the current major version. The repo pins `pg-boss` 12.38.2 (`apps/api/package.json:47`). **Checked in B8:** 12.38.2 has `policy: 'exclusive'` (its `QueuePolicy` type: "only allows 1 job to be queued or active. Can be extended with singletonKey"), backed by a unique index on the queue name and `singleton_key` for jobs up to `active`, which includes `retry`. `retryDelayMax` and `expireInSeconds` are queue options there too. So the queue is created exactly as the table says.

**`book-delivery` handler**, given `{ deliveryId }`:
1. Read the delivery.
2. **If `status = booking`:** a previous run stopped in the middle of a provider call (worker restart, or `expireInSeconds` passed). The outcome is unclear, so never call `book` again. Instead: `booking → needs_staff` (01's `hand_to_staff`), `last_error = 'Booking was interrupted. Check the provider before booking again.'`, a `staff_alert` (reason `needs_staff`). Return.
3. **If `status != pending`:** return. Someone else moved it.
4. **Claim** (01's `start_booking`): `UPDATE deliveries SET status='booking', attempts=attempts+1 WHERE id=$1 AND status='pending' RETURNING attempts`. Zero rows: return.
5. `result = provider.book(job)` with `attempt` = the returned `attempts`.
6. One transaction, by `result.outcome`:
   - `booked` (01's `book`): apply `update` (§3.2), `booked_at`, a `delivery_events` row. No email (01 §7 has none for `booked`).
   - `retry` with `attempts < 3` (01's `retry_booking`): `booking → pending`, `last_error`, an event row. Then **throw**, so pg-boss retries after the backoff.
   - `retry` with `attempts >= 3`, or `needs_staff` (01's `hand_to_staff`): `booking → needs_staff`, `last_error`, an event row, a `staff_alert` (reason `needs_staff`). Return (no pg-boss retry).
7. If the process dies between 5 and 6, the job expires after 120 seconds, and step 2 hands it to staff.
8. **(B8)** If the call outlasts the job and the next run has already handed the delivery to staff, step 6 finds it no longer `booking`. A `booked` answer is then canceled at the courier at once and logged ("Canceled TEST-...: the courier booked it after it went to staff"), so staff booking it by hand never sends a second rider. A cancel the courier refuses is logged for staff to cancel with the courier.

**`refresh-deliveries` handler:**
- Takes automated deliveries in `booked`, `rider_assigned` or `picked_up`, oldest updated first, at most 50. As built (B8) there is no "older than 1 minute" filter: it was there to leave a delivery a webhook just updated alone, no webhook is wired yet, and with it a delivery that moved in one run would skip the next.
- Calls `provider.refresh(external_ref)` for each, one at a time. Grab's sandbox allows 5 requests a second [GE-1].
- Applies each result with the forward-only rule, **one step at a time**: a courier that is two steps ahead (booked, then delivered) is walked through `rider_assigned` and `picked_up` in one transaction, so each step keeps its time, its log row and its emails. A provider status of `needs_staff`, `failed` or `canceled` (Grab `FAILED`, a cancel we didn't ask for) goes `hand_to_staff` with the courier's error, never straight to an end (§3.2). A thrown error is logged and the run moves on, as `cleanUpFiles` does (`apps/api/src/jobs/cleanup.ts:35-47`).
- Also hands to staff any automated delivery still `pending` or `booking` 10 minutes after its last change (01 §6) **whose `book-delivery` job is gone** (no job for it in `created`, `retry` or `active`), for example its retries ran out while the database was down. One whose job is still waiting (the worker was down) is left for the job. `last_error`: "No booking answer for 10 minutes. Check the provider before booking again."

### 3.5 Never double-book

1. **At most one active delivery per order:** a partial unique index on `deliveries.order_id` (00 §4, 01 §2.10). A replayed payment webhook can't make a second row (§2.4.4).
2. **One job at a time per delivery:** the `exclusive` queue with `singletonKey = deliveryId` (§3.4).
3. **One claim:** the compare-and-set in step 4. Two runs can't both reach `provider.book`.
4. **No blind retry:** `book` is retried only when the provider confirmed nothing was created (`retry`). An interrupted run or an unclear answer goes to `needs_staff` (steps 2 and 6). For Grab, "unclear" is resolved by asking Grab (§7.3).
5. **One provider at a time:** staff rebook with another provider (a new row, 00 §4) only after the old row has ended as `canceled` or `failed`, and its booking at the provider is canceled or never existed (§3.6).
6. **Manual bookings:** two staff can't both book one delivery in Maxim. **Take this delivery** claims it (`claimed_by_user_id`, 00 §4) with a compare-and-set, and the second person gets "Another staff member is booking this" (§4.4).
7. **Stray bookings:** a Grab webhook for a `deliveryID` we don't hold, whose `merchantOrderID` matches one of our orders, is canceled at once (§7.5).

### 3.6 The `needs_staff` handoff

**What leads to `needs_staff`:**
- every new `staff_maxim` delivery (00 §4)
- the booking was interrupted
- three failed attempts
- a permanent provider error (bad address, city not supported, over a limit)
- a provider status that needs a person: Grab `FAILED`, `IN_RETURN`, `RETURNED`, or a cancel we didn't ask for (§7.6)
- a staff action such as "Rider canceled"

**On entry:**
- a `staff_alert` (reason `needs_staff`, or `to_book` for a new `staff_maxim` delivery) to staff (`STAFF_ALERT_EMAILS`), with the order reference, `last_error` and a link to the console card
- the console's "Needs staff" list picks it up on its next poll (§8.1)

**Ways out**, all staff actions in the console (§4.4), each writing a `delivery_events` row with the staff member as actor:

| Action | Result | Guard |
|---|---|---|
| **Rebook in Maxim** (built in B8 as **Book it by hand instead**, the `rebook` action of 01 §5.7) | The old row ends as `canceled` (01's `cancel`), and a new `staff_maxim` row is created (01 §5.7 rebook, 00 §4), which waits in `needs_staff` for a claim. Then the §4.4 steps | If the old automated provider has an `external_ref`, the API first calls `provider.cancel(external_ref)`. It must succeed, or `refresh` must show Grab `CANCELED` or `FAILED`. Otherwise it is refused with the courier's reason (for example "already picked up"). As built: a failed or unanswered cancel refuses it (409 "The courier refused to cancel: ..."); the `refresh` route is for GrabExpress's phase |
| **Retry with GrabExpress** | The old row ends as `canceled`, and a new `grabexpress` row is created (01 §5.7 rebook) with a new `book-delivery` job | Only when `external_ref` is null (nothing was booked). Not built (GrabExpress isn't wired) |
| **Resume** | Forward to the status the provider reports now (`refresh`), a forward move from `needs_staff` (00 §4) | When the provider shows the booking is fine (for example a late webhook). Not built in B8: the test courier never hands over a booking that is fine |
| **Mark failed and close the order** | Delivery `failed` (01's `fail`), then the order `paid → failed` (01 §3.2), emails. Staff record the refund separately (§2.8) | A reason is required |
| **Cancel delivery and close the order** | The provider's `cancel` first if booked, then delivery `canceled` (never after `picked_up`, 00 §4), then the order `failed`, emails. Staff record the refund separately (§2.8) | A reason is required. Not built: **Close as failed** covers it |

As built (B8), the console offers a courier's delivery only these two ways out, and only once it is in `needs_staff`: **Book it by hand instead** and **Close as failed**. Once the rider has picked it up (`picked_up_at` set), Book it by hand instead is refused (409 "The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive.") and not offered: a second rider can't fetch goods the first one holds (00 §4). While the courier has it (`pending` to `picked_up`), staff watch it in **In progress** and the API refuses their steps (409 "The courier is handling this delivery"), so two hands never move one delivery.

These exits follow 00 §4: from `needs_staff`, staff move a delivery forward, or end it as `failed` or `canceled`.

### 3.7 `delivery_events`

00 names the table: "a log of every webhook, provider call and staff action, with its payload and at most one evidence file per row". 01 §2.11 defines its columns:
- `id`
- `delivery_id`
- `kind` (`webhook`, `job`, `staff_action`, `staff_note`): a Grab webhook is `webhook`, a worker run or refresh is `job`
- `actor_user_id` (null unless staff)
- `from_status`, `to_status` (`delivery_status`, nullable)
- `provider_event_id` (text, nullable), unique per delivery
- `payload` (jsonb), which also keeps the provider's own status word
- `note`
- `evidence_file_id`
- `created_at`

**Dedupe keys** (stored in `provider_event_id`, since GrabExpress sends no event id):
- Grab webhook: `webhook:<status>:<timestamp>`
- refresh: `refresh:<status>`, so a status read twice is logged once
- staff actions and job runs: null

**Evidence files:** at most one per row (00 §4). Staff can attach a screenshot, for example of the Maxim booking (`evidence_file_id`, purpose `delivery_evidence`, 01 §2.11).

**Data kept:** payloads hold the names, phones and addresses sent to the provider. The rule that couriers get only the minimum (research §4.2, Data Privacy Act) holds because `Place` carries only what §4.2 lists.

### 3.8 `test_courier` (prototype only, B8)

**Why** (Glenn, 2026-12-01: "Yes, with a test courier"): booking a Maxim ride by hand for every paid order "isnt true in terms of the expected output this should be automated ... so the pipeline is seamless". No courier with an API is open to us in Davao yet (§6, §7.1, §13), so the prototype gets a courier that isn't one. It runs the whole automated pipeline (§3.3 to §3.6), and a real courier plugs into the same pipeline later by implementing the same interface (§3.1).

**Behavior:**

| Method | What it does |
|---|---|
| `quote` | The distance formula's fee (01 §5.8), basis `formula`, exactly like `staff_maxim`. Too far: refused |
| `book` | Answers `booked` at once, with `external_ref` `TEST-<order reference>-<booking time in base 36>` (for example `TEST-ORD-0042-MIOK3X2A`) and a simulated fare: the formula fee **before it is rounded up** to `DELIVERY_ROUND_TO` (at 3.46 km, ₱60.22 against the ₱65 charged). So the counts page's fee against the fare shows a small, plausible difference |
| `refresh` | Stateless: worked out from the booking time in the reference. One step every `TEST_COURIER_STEP_SECONDS`: `rider_assigned` after one step, `picked_up` after two, `delivered` after three, then it stays `delivered` |
| `cancel` | Succeeds before pickup (under two steps); after it, refused: "The test rider already picked it up" |

- **The rider is invented:** "Test Rider", plate `TEST 001`, phone `+639000000009`, a number in the seed's non-working pattern (the shopper's and vendor's pages have Call rider). `tracking_url` stays null, so no Track on map.
- **The fallback, on purpose:** when the address's **Notes for the rider** contain the words `no rider` (any case, as words: "No riders park here" doesn't count), `book` answers `needs_staff` with "The test courier found no rider." Nothing is booked, so `external_ref` stays null. The delivery waits in Needs staff with that reason, and staff **Book it by hand instead** (§3.6). The phrase is in a field the shopper already fills in (`delivery_addresses.notes`, copied to `dropoff_snapshot.notes`), so the fallback needs no new field and can be shown from the app.
- **How long a trip takes:** the `refresh-deliveries` job runs once a minute (pg-boss schedules by the minute), so with the default step of 60 seconds a paid order reaches delivered in 3 to 4 minutes. Each state shows for about a minute; when a run comes late, two steps can land in one run and the shopper's page skips a state (the log and the emails still have every step). A step of 90 seconds keeps every state on the page for at least one run (the end-to-end test uses it).

**Config:**

| Key | Default | Valid | Meaning |
|---|---|---|---|
| `DELIVERY_PROVIDER` | `test_courier` | `test_courier`, `staff_maxim`, `grabexpress` | The prototype is test-only, so new deliveries book themselves unless `staff_maxim` is chosen. `maxim_business` is refused (§6) |
| `TEST_COURIER_STEP_SECONDS` | 60 | whole number from 1 to 3600 | Seconds between the test courier's steps |

**Limits:**
- **Test mode only.** The API and worker refuse to start with `DELIVERY_PROVIDER=test_courier` unless `PAYMENTS_MODE=test`, next to the payment guard (§2.7, 01 §8). It never calls anyone and never moves money: the fare is a number on the row.
- **Not a real courier:** no rider, no route, no failure but the one asked for. It proves the pipeline (claim, book, refresh, forward-only steps, the handoff to staff, the order completing with its emails), not that a courier in Davao would do the same.
- **No webhooks:** it is only polled. Late, equal and out-of-order updates are still covered by the forward-only rule and its tests (§10.4).
- **H4 counts it as booked without staff** (01 §5.10), so the prototype's "Booked without staff" now measures the pipeline, not a courier. Read it with that in mind.

## 4. staff_maxim

### 4.1 What Maxim supports (research §2 and §5.8)

| Need | Finding | Effect on the console |
|---|---|---|
| Book for someone else | Yes. "You enter their phone number, and they get notifications". A separate pickup contact: **not found** | The consumer's phone is the "someone else" phone. The vendor's contact goes in the driver note |
| Parcel delivery in Davao | The Davao delivery page describes buying food and medicine. A Davao parcel page: **not found**. Couriers go "on foot or by scooter, bicycle, or car" | Booking non-food goods from a booth is unconfirmed (§13) |
| Price before booking | Davao delivery rates: **not found** | Staff type the fare Maxim shows |
| Paying the fare | "Cash or bank card". GCash: not confirmed | Book with the account's card **(proposed)**, so no cash changes hands between the booth, the rider and Troika |
| Size, weight, value limits | **Not found** | The console shows the item list and value. Staff judge |
| Tracking link for the recipient | **Not found**. "Only the customer sees the in-app map" | `tracking_url` stays null. The consumer sees the statuses staff set |
| Booking reference | A Maxim order number on the booking screen: **not found** | The field is "Maxim booking reference". 00 §4 requires one for `booked`; what to enter when the app shows none is 04 §5 Q24 |
| Rider details | Maxim names "the vehicle's brand, model, colour and plate on arrival" (T&C 3.6, research §5.8) | Staff copy name, phone and plate from the Maxim app |
| Who may hold and use the account | "Only the holder may use an account" (PH Terms §V.1(j)). The customer terms are "addressed to any natural person" (T&C 1.1, research §5.8) | See §4.5 |

### 4.2 The console card: fields ready to copy

The console card is admin only (`AdminGuard`, `apps/api/src/auth/admin.guard.ts:8-16`). Values come from `orders.pickup_snapshot` and `orders.dropoff_snapshot`, taken when the order is placed (00 §4), so later edits don't change a booked delivery. The keys below are 01's (01 §9.2).

**Designed for the account holder's phone** (02 P9). One named staff member books every `staff_maxim` delivery on their own phone (§4.5), switching between the console and the Maxim app. Text copied on a laptop can't be pasted on that phone, so the card is drawn phone first:
- **Numbered blocks in Maxim's booking order:** 1 Pickup, 2 Drop-off, 3 Recipient phone, 4 Driver note. The order of Maxim's booking form is **not found**; this order is a guess to confirm with the first test booking (04 §5).
- **Copy buttons:** each field has its own **Copy**, and each block has **Copy block**. The driver note is one paste for most of the booking.
- **Copy formats:** phone numbers copy as digits only, with no spaces or "+63" box ("09000000001"; the form the Maxim app accepts is to confirm with the first test booking). Pins copy as "latitude, longitude" with 6 decimals. Amounts copy without the peso sign.
- **Copied state:** a tapped **Copy** reads "Copied" with a check, is announced in the page's status region (02 §3.6), and stays checked for this delivery on this phone (kept in the browser, a convenience only, never a record), so after switching apps the staff member sees where they left off.

**One block per leg** (00 §4, staff handoff). Blocks 1 and 2 have the same fields in the same order: name and phone, landmark, address, barangay and city, pin coordinates, Plus Code, and a Google Maps link (`https://www.google.com/maps/search/?api=1&query=<lat>%2C<lng>`, the snapshot's `mapsUrl`). Each of the two also has **Copy coordinates** (the pin as "latitude, longitude") and **Open map** (the Google Maps link in a new tab).

**Block 1, pickup (Maxim's pickup point):**

| Field | Source | Example (seed data) |
|---|---|---|
| Name and phone | `pickup_snapshot.vendorName` and `vendorPhone` (the vendor's `users.full_name` and `users.phone`, `schema.prisma:52-56`), with `shopName` (`vendor_profiles.shop_name`, `schema.prisma:312`) | "Ana Example, +63 900 000 0001 (Sample Crafts)" |
| Landmark | `pickup_snapshot.landmark` (`events.landmark`, 01 §2.3) | "Beside the covered court's main gate" |
| Address | `pickup_snapshot.venueName`, `addressLine` (from `events`, `apps/api/prisma/schema.prisma:418-421`) | "Sample Weekend Market, 12 Example St" |
| Barangay and city | `pickup_snapshot.barangay`, `city` (01 §2.3, 9.2) | "Barangay Sample, Davao City" |
| Pin coordinates | `pickup_snapshot.latitude`, `longitude` (from `events`, `schema.prisma:422-423`), as "7.070000, 125.610000" (a rounded seed pin, not a real venue) | |
| Plus Code | `pickup_snapshot.plusCode` (01 §5.3) | |
| Google Maps link | `pickup_snapshot.mapsUrl` | |
| Booth | `pickup_snapshot.slotLabel`: `slots.label` and `section` of the vendor's assignment (`schema.prisma:563-570`, through `slot_assignment_slots`, `schema.prisma:758-772`). Several slots are joined: "A3, A4 (Section B)" | |
| Entry instructions | `pickup_snapshot.entryNotes` (`events.ingress_info`, `schema.prisma:432`) | "Riders enter at Gate 2" |

**Block 2, drop-off (the "someone else"), and block 3, the recipient phone:**

| Field | Source |
|---|---|
| Name and phone | `dropoff_snapshot.recipientName` and `phone` (from `delivery_addresses`, 00 §4) |
| Landmark | `landmark` |
| Address | `addressLine` |
| Barangay and city | `barangay`, `city` (from the PSGC lookup, 01 §5.3) |
| Pin coordinates | `latitude`, `longitude` |
| Plus Code | `plusCode` |
| Google Maps link | `mapsUrl` |
| Notes for the rider | `notes` |
| Recipient phone (block 3) | `dropoff_snapshot.phone`, copied as digits only |

**Block 4, driver note** (one text, ready to paste into Maxim's comment field): both leg blocks and the items. Its phone numbers stay readable with spaces, because the rider reads them:

```
PICKUP: Ana Example, +63 900 000 0001 (Sample Crafts)
Landmark: Beside the covered court's main gate
Sample Weekend Market, 12 Example St, Barangay Sample, Davao City
Booth A3 (Section B). Riders enter at Gate 2.
Pin 7.070000, 125.610000 · Plus Code <from the pin>
https://www.google.com/maps/search/?api=1&query=7.070000%2C125.610000
DROP-OFF: Ben Example, +63 900 000 0002
Landmark: beside the green gate, near Purok 5 chapel
<address line>, Barangay <from the pin>, Davao City
Pin <lat>, <lng> · Plus Code <from the pin>
<Google Maps link>
Order ORD-0001: 2 x Canvas tote bag, 1 x Keychain. Non-food. Handle with care.
```

Maxim's comment field length limit: **not found**. Grab's equivalent takes 1,000 characters [GE-1]. The note is cut to 1,000 characters for both, dropping the links first (proposed).

**Staff steps in Maxim** (00 §4). No evidence was found that Maxim accepts pasted coordinates, map links, Plus Codes or deep links: users search, then drag the pin. So for each leg, staff:
1. search the landmark (or the address) in Maxim's search
2. tap **Open map** and move Maxim's pin until it matches the pin there
3. paste the driver note (block 4) into Maxim's comment field, and the recipient phone (block 3) as the "someone else" number.

One test booking settles the rest (04 §5 Q27): whether Maxim's search takes coordinates or a Plus Code, how long the comment can be, whether links are tappable for the driver, and how far the pin snaps.

**Item description:**
- The items: `order_items.quantity` × `name_snapshot`, one per line.
- Declared value: `orders.subtotal` in pesos.
- "Non-food" (the prototype allows non-food only, 00 §2).

**Also on the card:**
- the order reference
- the time paid and the time waiting
- `quote_amount`, the fee the consumer paid, so staff see the budget
- the `delivery_events` log

### 4.3 What staff enter back

| Field | Column | Required at |
|---|---|---|
| Maxim booking reference | `external_ref` | `booked` (00 §4: "booking reference entered"). Maxim's reference format is **not found** (04 §5 Q24) |
| Fare in pesos | `fare_amount` | `booked` |
| Rider name | `rider_name` | `rider_assigned` |
| Rider phone | `rider_phone` | `rider_assigned` (validated with `phoneSchema`, `packages/shared/src/onboarding.ts:9-15`) |
| Plate | `vehicle_plate` | `rider_assigned`. Optional for a courier on foot or bicycle |
| Note | `delivery_events.note` | Optional. Required for fail and cancel |
| Screenshot | `delivery_events.evidence_file_id` | Optional, one per row (00 §4) |

The fare is what Troika actually paid Maxim, while the consumer paid the distance formula's fee (`quote_amount`, `delivery_fee_basis = formula`). The B7 metrics page compares the two by distance (`orders.delivery_distance_km`), so the delivery fee config can be calibrated on real fares (00 §4, Delivery fee; 04 §5 Q6).

### 4.4 Status updates staff make

Every action is `POST /api/admin/deliveries/:id/actions` with `deliveryStaffActionSchema` (01 §5.7). It does a compare-and-set on the expected current status: a stale screen gets `409` "This delivery changed. Reload to see the latest." (02 P9). Each action writes a `delivery_events` row (`kind: staff_action`, `actor_user_id`).

| Button (01 action) | From | To | Needs | Emails (§8.2) |
|---|---|---|---|---|
| Take this delivery, or Take over after a confirm (`claim`, 02 P9) | `needs_staff` | No status change: `claimed_by_user_id` and `claimed_at` are set (00 §4) | | |
| Save booking (`book`) | `needs_staff` | `booked` | Booking reference, fare | None (01 §7 has no `booked` email) |
| Save rider (`assign_rider`) | `booked` | `rider_assigned` | Rider name, phone, plate | `delivery_rider_assigned` to the consumer and vendor |
| Mark picked up (`pick_up`) | `rider_assigned` (or `booked`, if staff missed the rider step: rider fields then required) | `picked_up` | | `delivery_picked_up` to the consumer |
| Mark delivered (`deliver`) | `picked_up` | `delivered`, order `completed` | | `order_completed` to the consumer and vendor |
| Rider canceled (`take_over`) | `booked`, `rider_assigned` | `needs_staff` | Note | None: staff took it over themselves (01 §3.4) |
| Close as failed (`fail`, then the order's `fail`) | `booking`, `booked`, `rider_assigned`, `picked_up`, `needs_staff` | delivery `failed`, then order `failed` | Reason | `order_failed` to the consumer and vendor |
| Cancel delivery and close order (`cancel`, then the order's `fail`) | `pending`, `booking`, `booked`, `rider_assigned`, `needs_staff` (never after pickup, 00 §4) | delivery `canceled`, then order `failed` | Reason | `order_failed` to the consumer and vendor |

The buttons are 02 P9's names. The panel shows only the next one as the primary button; Close as failed and Cancel delivery sit apart at the end (02 P9, step 9).

Staff record the refund separately once they have handled it (§2.8). Booking again after a rider cancels: the delivery is back in `needs_staff` with its claim, and the claimer books it again (`needs_staff → booked`).

### 4.5 The Maxim account

- The research's allowed form was "one Troika account that our staff use" (research §2). Two findings narrow it:
  - "Only the holder may use an account" (PH Terms §V.1(j))
  - the customer terms are "addressed to any natural person" (T&C 1.1, research §5.8)
- So the account is held by **one named staff member, a natural person**, who books every `staff_maxim` delivery on their own phone, paid with a Troika card (00 §4; **inferred from both clauses**). Other staff can't book from that account.
- Whether Maxim accepts a person booking many deliveries for others this way is for Maxim to answer (§13). Until then, `staff_maxim` is only for seed and test data, as the whole prototype is (00 §1).
- **Data privacy:** the basis for giving the consumer's name, phone, address and pin to the courier and its rider is the contract (Data Privacy Act §12(b), 00 §4), so the checkout shows a privacy notice, not a consent check box (02 P5). The vendor accepts the Vendor Terms for theirs (02 P2). Both wordings are drafts for the lawyer. The copy is 02's.
- The Maxim account's password and one-time codes **never** go in the repo, `.env` or Render. They stay on the staff member's phone (§9).

## 5. maxim_web: on hold

**Not built.** No code, no queue, no config. `MAXIM_WEB_ENABLED` is removed (00 §4). The reasons, from the feasibility check (research §5.8, read 2026-11-29 by that check, not re-read for this file):

1. Maxim's PH Public Offer defines the Application to include "online ordering services available in the official website of MAXIM". Clause V.1.n(x) forbids using it "in any other way not expressly provided for in this Agreement" (https://legal.taximaxim.com/public-offer/?country=PH&intl=en-US).
2. The customer terms are "addressed to any natural person" (https://legal.taximaxim.com/tc-information/?country=PH&city=7512&intl=en, 1.1), so a company may not be able to hold a customer account.
3. https://taximaxim.com/robots.txt disallows AI agents by name (`GPTBot` among them, research §5.8). No AI tool opens taximaxim.com pages for this project (research §5.8 "Rule for future research").

**If Maxim ever approves it in writing**, these guardrails from research §5.7 apply, and this section is rewritten before any code:
- It acts only as our staff would: one account, the public web order form, one order at a time, at normal volume.
- It never gets past CAPTCHAs or bot detection, never fakes devices, fingerprints or locations, never decompiles the app or calls private APIs, and never rotates accounts.
- Anything unexpected (a CAPTCHA, a code it can't meet, a changed layout, an error) sends the delivery to `needs_staff` with the §4.2 card ready.
- Every run is logged with a screenshot in the private R2 bucket.
- It has an off switch that defaults to off, and `staff_maxim` stays ready as the fallback.

## 6. maxim_business (reserved)

**What exists:** the enum value `maxim_business` in `delivery_provider` and an interface stub (00 §4), and nothing else.
- The stub's methods throw "maxim_business is reserved and not built yet" (§3.1). No real class.
- At start, `DELIVERY_PROVIDER` must be `staff_maxim` or `grabexpress`. `maxim_business` (or anything else) is refused with "maxim_business is reserved and not built yet". The check is in 01's `assertOrderConfig` (01 §8), next to `assertPaymentsTestMode` (§2.7).

**The lead** (research §5.8):
- delivery.taximaxim.com: "arrange deliveries on their behalf through the Maxim service", "Share a tracking link with your customers", and a Submit inquiry form.
- MaximMerchant (merchant-id.taximaxim.com): the Philippines is listed, and "The delivery is paid for by the customer".

When read for this file [MX-1]:
- delivery.taximaxim.com was served in Russian. It listed the Philippines ("Филиппины") among its countries and "Давао" (Davao) in the inquiry form's city list. It said a route link can be sent to the buyer, and it named no API.
- The inquiry form asks for name, city, phone, email and a message.
- MaximMerchant rendered only its title to the fetch tool [MX-2], so its text is taken from research §5.8.

**What we must learn from Maxim before building it** (also §13):

| Question | Why it matters to the interface |
|---|---|
| Does the business delivery service or MaximMerchant run in **Davao City** today? | Nothing to build otherwise |
| Can the pickup be a **third party** (a vendor's booth at a venue), not the account holder's shop? | Every pickup is a different vendor |
| Is it an **API**, or a merchant dashboard only? Webhooks or a status endpoint? | API: `book`, `refresh` and `cancel` as in §3.1. Dashboard only: it is `staff_maxim` with a different screen (`manual: true`) |
| **Who pays**: the merchant account, or "the customer" (the recipient, in cash)? | 00 §4 says Troika pays the courier, and cash on delivery is out of the prototype (00 §3). A recipient-pays model changes the delivery fee flow |
| **Tracking links:** for the recipient, does it expire? | Fills `tracking_url` |
| Booking reference, rider name, phone and plate in the response? | Fills §3.2 |
| Cancel rules, limits (size, weight, value), banned items, Davao rates | Quote and `needs_staff` rules |
| Can a corporation hold the account, and what documents? | §4.5 |
| A data-sharing agreement (Data Privacy Act) | Research §4.2 |

## 7. grabexpress (sandbox)

Everything here is from [GE-1] unless marked otherwise.

### 7.1 Access and authentication

- **Sandbox:** "All the countries can be tested on Sandbox ... You need to select the country under the configurations tab before you start using any of these APIs. No additional access is required."
- **Production:** "The configurations and access to the APIs are provided at a country/city level. So please specify to your GrabExpress Business PIC on which country and city you want to get access to." **Production access for Davao City is not confirmed** (research §3: "Grab must switch on production access for Davao City"). The prototype uses the sandbox only.
- **Base URLs:** sandbox `https://partner-api.grab.com/grab-express-sandbox`, production `https://partner-api.grab.com/grab-express`. The client **hard-codes the sandbox URL**. No variable can point it at production.
- **OAuth 2.0 client credentials:** create a client in the GrabPlatform Dashboard ("Project -> Add OAuth 2.0 Clients").
  - `POST https://partner-api.grab.com/grabid/v1/oauth2/token`, the same URL for staging and production.
  - Headers: `Cache-Control: no-cache`, `Content-Type: application/json`.
  - Body: `client_id`, `client_secret`, `grant_type: "client_credentials"`, `scope: "grab_express.partner_deliveries"`.
  - Response: `access_token`, `token_type: "Bearer"`, and `expires_in` (`604799`, "Token lifespan is 7 days by default").
- **Token reuse:** "You should request token only when token expire or got `401 Unauthorized` error response". Each process (API, worker) keeps the token in memory until `expires_in` minus 1 hour. On a `401` it gets a new token and retries once.
- **Calls:** every call sends `Content-Type: application/json` and `Authorization: Bearer <token>`.
- **Logging:** log the `X-Grabkit-Grab-Requestid` response header on every call, as Grab asks ("At a minimum, partners should log the X-Request-ID or X-Grabkit-Grab-RequestId header values"). It goes into `delivery_events.payload`.
- "Sandbox credentials" versus production credentials: "you can request access to Grab production credentials" after testing, so the two sets differ.

### 7.2 Quote: `POST /v1/deliveries/quotes`

| Grab field | Required | Our value |
|---|---|---|
| `serviceType` | no | `INSTANT` ("we will immediately try to find a driver") |
| `vehicleType` | no (default `BIKE`) | `BIKE` |
| `codType`, `cashOnDelivery` | no | Not sent. "Do not pass this field if order is not a COD order". Cash on delivery is out of the prototype (00 §3) |
| `packages[]` | yes | One package: `name` = `Order ORD-0001` (500 characters max), `description` = the item lines (500 max), `quantity: 1`, `price` = subtotal ("Total cost of goods sold"), `dimensions: { height: 0, width: 0, depth: 0, weight: 0 }` |
| `origin.address` | yes | Venue `address_line`, `city` |
| `origin.keywords` | no | `<venue_name>, booth <label>` |
| `origin.cityCode` | no | `DVO`. The city codes page lists "PH, Davao, DVO" (country, city, code) [GE-2]. It is "Required for address resolution when certain partners don't send latitude, longitude values" |
| `origin.coordinates.latitude`, `.longitude` | yes | Venue pin. "At least 6 digits after the decimal point" (numeric(9,6) gives 6) |
| `destination.*` | yes | The same fields from the drop-off snapshot. `keywords` = address `notes`, first 100 characters |
| `paymentMethod` | no ("required if promoCode is supplied") | Not sent |

- **Package size:** products have no size or weight in 00 §4. Zeros follow Grab's own example request, and "When packages details aren't provided, a single cheapest category package is assumed". That zero dimensions are read as "not provided" is **(inferred)**.
- **Response:** `quotes[]`, each with `service { id, type, name }`, `currency { code, symbol, exponent }`, `amount` ("Shipping fee"), `estimatedTimeline { pickup, dropoff }` and `distance` (metres). We take the `INSTANT` quote's `amount` as `orders.delivery_fee`, in pesos, locked at placement with `orders.delivery_fee_basis = courier_quote` (00 §4). `orders.delivery_distance_km` is our own estimate (01 §5.8), not Grab's `distance`.
  - That `amount` is in major units (pesos, not centavos) is **(inferred)** from the example (`"amount": 11` with SGD). Check the first sandbox response.
  - "The quote will change in distance, time of the day or the size of the parcel". How long a quote holds: **not found**.
- **Errors:** 4xx messages include "Distance SLA Exceeded", "City not supported ... City hasn't been activated for your project", "Multi-City Delivery not supported", and "Package over size limit. Default size threshold is 50cm height, 50cm width, and 50cm depth". The default maximum distance is 35 km ("Supported Configurations"). Our own `DELIVERY_MAX_KM` check (00 §4) runs first, so a trip over it never reaches Grab.
- **Multi-city:** "Multi-city orders are not permitted except for some exception cities", and none are in the Philippines. A drop-off in Samal is refused, which matches `DELIVERY_AREA_CITIES` (Davao City, 00 §4; 04 §5 Q5).

### 7.3 Book: `POST /v1/deliveries`

Same fields as the quote, plus:

| Grab field | Required | Our value |
|---|---|---|
| `merchantOrderID` | yes | `ORD-0001-<attempt>`, for example `ORD-0001-1`. One per attempt, so a cancel by merchant order id targets one attempt (below) |
| `serviceType` | **yes** here | `INSTANT` |
| `paymentMethod` | no (default `CASHLESS`) | `CASHLESS`. Troika's account pays (00 §4). How CASHLESS is billed: "according to your service agreement" (**not found** in detail) |
| `payer` | no (default `SENDER`) | `SENDER`. "Sending a RECIPIENT value for CASHLESS payments will result in an error" |
| `highValue` | no | `false` |
| `sender.firstName`, `lastName` | first name yes | The vendor's name, split on the first space |
| `sender.companyName` | no | The shop name |
| `sender.phone` | yes | Vendor phone without the `+` ("Phone number must start with country code without +"), for example `639000000001` |
| `sender.email` | yes | Not sent. The table marks it required but adds "Either email or phone MUST be available". If the sandbox rejects this, send the vendor's email and note it in this file |
| `sender.smsEnabled` | yes | `false` ("This feature is not supported yet") |
| `sender.instruction` | no | The driver note (§4.2), up to 1,000 characters. "Displayed on the driver's app when the driver is picking up" |
| `recipient.*` | first name, phone, email (see above), `smsEnabled` | From the drop-off snapshot. `smsEnabled: false` for the prototype ("When SMS is enabled, SMS will be sent to recipient to notify them upon successful pickup"). Test data only |
| `schedule` | no | Not sent. Scheduled orders also "work in PROD, but not on the developer console" |

**Response:**
- `deliveryID` (for example `IN-2-00D2B1CBMWBO7JND48J5`), `merchantOrderId`, `status` (for example `ALLOCATING`), `trackingURL` ("only generated upon successful driver allocation. For Staging only. Mocked URL"), `courier` ("always null for Create Delivery API"), `quote.amount` and `pickupPin`.
- We store `deliveryID` in `external_ref` and `quote.amount` in `fare_amount`, and map `status` (§7.6). Allocation for `INSTANT` is "generally in the next 5-10 minutes".

**Mapping errors to `BookResult`:**
- `400` and other 4xx with the messages above: `needs_staff` (permanent).
- `401`: refresh the token and retry once inside `book`. A second `401`: `needs_staff`.
- `429`: `retry`. That a 429 means the request wasn't processed is **(inferred)**.
- `409` "Unable to create a delivery": `needs_staff`.
- **Timeout, connection reset, `500`, `503` or `504`** (Grab: "You may retry the request"): the outcome is unclear. Grab doesn't dedupe by merchant order id ("One merchant order ID can be linked to multiple active delivery IDs"), so a blind retry could book twice. Before returning, `book` calls `DELETE /v1/merchant/deliveries/ORD-0001-<attempt>`:
  - `204` (a stray booking existed and is now canceled): `retry`
  - `404` ("Invalid OrderID", nothing was booked): `retry`
  - anything else, including `409` "Can not cancel when the parcel is processed": `needs_staff`

  That a `404` right after a `5xx` reliably means "nothing exists" is **(inferred)**. The stray-webhook rule in §7.5 is the backstop.

### 7.4 Refresh and cancel

**Refresh:** `GET /v1/deliveries/{deliveryID}`. "Partner can call this API anytime after the delivery has been created". It returns:
- `status`
- `trackingURL`
- `courier { name, phone, pictureURL, rating, coordinates, vehicle { licensePlate, model, physicalVehicleType } }`
- `timeline { create, allocate, pickup, dropoff, completed, cancel, return, fail }`
- `advanceInfo.failedReason`, with codes "2|Driver canceled : fake sender/order", "5|Canceled by Grab Operator" and "6|Could not find driver"

`refresh` maps these onto `ProviderUpdate`: rider name, phone and plate from `courier`, plus `trackingUrl`, `status` (§7.6) and `error = failedReason`.

**Cancel:** `DELETE /v1/deliveries/{deliveryID}` returns `204` on success, `404` for an invalid id, and `409` "Can not cancel when the parcel is processed".

Grab's cancel rules disagree with each other:
- The cancel endpoint text says it is allowed "if the order is in state QUEUEING OR ALLOCATING OR PICKING_UP".
- The Cancellations table allows Allocating, Pending_PickUp and Picking_Up, and refuses Pending_Drop_off, In_Delivery, Failed, Canceled and Completed.
- Cancel by merchant order id needs every linked delivery in "QUEUEING OR ALLOCATING OR PENDING_PICKUP OR PICKING_UP".

We call cancel and trust its answer, and never pre-check the status. "GrabExpress doesn't charge a cancellation fee".

### 7.5 Tracking webhook

**URL and authentication:**
- `POST https://<public web host>/api/webhooks/grabexpress`, defined by us ("Both are defined by the partner").
- Grab sends `Content-Type: application/json`, plus optional `Authorization` ("API access token key provided by partner") and `Authorization-Id` headers. There is **no signature**.
- We give Grab a random secret, `GRABEXPRESS_WEBHOOK_SECRET`, as the `Authorization` value. The handler compares it with `timingSafeEqual`. If it is missing or wrong: `401`.
- Where the sandbox webhook URL and its credentials are entered: **not found** (the developer console's configurations tab is likely, **(inferred)**). For production: "please pass your production tracking webhook and auth credentials to GrabExpress Tech Support".
- Grab expects "Status 200 OK with or 204 No Content".

**Payload fields:**
- `deliveryID`, `merchantOrderID`
- `timestamp` (Unix seconds, UTC)
- `status`
- `trackURL` ("expires in 48 hours and only available after the driver picks up the items". This conflicts with the create response, which says it is generated "upon successful driver allocation")
- `pickupPin`
- `failedReason` (only with `FAILED`)
- `sender { name, address, relationship }`, `recipient { name, address, relationship }`
- `driver { name, phone, licensePlate, photoURL, currentLat, currentLng }`
- `distance`
- `pickupProofURL`, `dropoffProofURL`, `cancelProofURL` (each "expires in 2 hours")

**Handling** (inline, one transaction, answer `204`):
1. Check `Authorization`.
2. Find the delivery by `external_ref = deliveryID`.
3. **Not found, but `merchantOrderID` matches `ORD-xxxx-n` of one of our deliveries:** it is a stray booking from an unclear attempt (§7.3). If its status can still be canceled, queue `cancel-stray-delivery` (`DELETE /v1/deliveries/{deliveryID}`), log it on that delivery, and send staff a `staff_alert`. Answer `204`.
4. **Not found at all:** log a warning and answer `204`.
5. Insert `delivery_events` with `provider_event_id = webhook:<status>:<timestamp>` (§3.7). On a unique conflict it is a duplicate: answer `204`.
6. Map and apply with the forward-only rule (§3.2), storing rider fields and `tracking_url`.
7. On an error, answer `500`. Whether Grab retries webhooks: **not found**. The `refresh-deliveries` job (§3.4) covers missed ones.

Proof-of-delivery URLs expire after 2 hours. They are kept in the event payload only, and are not downloaded in the prototype.

### 7.6 Grab statuses → `delivery_status`

Grab's states table: "State (in Get Delivery Details)" and "Webhook State". The webhook spells `CANCELLED`, the details API `CANCELED`. Both are mapped.

| Grab status | Grab's meaning | `delivery_status` | Notes |
|---|---|---|---|
| `QUEUEING` | "Initial state of scheduled orders" | `booked` | Not expected: no scheduled orders |
| `ALLOCATING` | "Allocating a driver" | `booked` | |
| `PENDING_PICKUP` | "Driver has been assigned the job, but haven't started the job" | `rider_assigned` | |
| `PICKING_UP` | "on the way to pick up the parcel" | `rider_assigned` | |
| `PENDING_DROP_OFF` | "Driver has picked up the parcel, and on the way to the receiver" | `picked_up` | |
| `IN_DELIVERY` | "Driver has arrived to receiver's place" | `picked_up` | The consumer page may say "Rider has arrived" from the provider status |
| `COMPLETED` | "Order successfully delivered" (final) | `delivered` | Order `completed` |
| `IN_RETURN` | "DROPPING_OFF failed due to various reasons" | `needs_staff` | |
| `RETURNED` | "Driver returned the parcel" (final) | `needs_staff` | Staff close it as failed, or rebook |
| `CANCELED` / `CANCELLED` | "Canceled by Sender" (final) | `canceled` if we asked (a staff cancel is in progress), else `needs_staff` | |
| `FAILED` | "Exceed SLA", "Canceled by driver", "Canceled by Grab ops" (final), with `failedReason` | `needs_staff` | No driver found shows as FAILED ("Unallocation Flows") |
| anything else | | no change | Logged, with the provider's status in `delivery_events.payload` |

### 7.7 Rate limits and limits

| API | Production | Sandbox |
|---|---|---|
| Get Delivery Quotes | 300 requests a second | 5 |
| Create, Get Details, Cancel, Cancel by Merchant Order ID | 33 | 5 |
| Tracking Webhook | 33 | 5 |

The prototype makes far fewer calls than this. On `429`, `book` returns `retry`, `refresh` waits for the next minute, and a quote shows "Try again".

**Other limits:**
- Weight and size limits, and the default 35 km distance, are set per contract ("You can align with the GrabExpress business team").
- The consumer page's limits (research §3: 20 kg, 40x40x32 cm, items over ₱10,000 banned) aren't in the API doc. Treat them as unconfirmed for the API.

**Testing the sandbox:** how to move a sandbox delivery through its states is **not found** in the API doc. The go-live steps say to "Execute all the happy and unhappy paths by placing orders on the developer console", so the console is the place to try (**(inferred)**).

## 8. Vendor order alerts and emails (F8)

### 8.1 The auto-refreshing inbox

**Why polling:** the base has "No websockets and no polling in the MVP. Signed-in screens refetch when the tab regains focus" (`docs/architecture.md:187`). Vendors answering within `ORDER_ACCEPT_MINUTES` from a booth need faster alerts than focus refetching gives (research §5.1). Polling is the smallest change: no new service, push setup or permissions.

**One shared hook** in `apps/web/src/lib/use-live-list.ts`. TanStack Query 5 is already used (`apps/web/package.json:18`).

```ts
useQuery({
  queryKey,
  queryFn,
  refetchInterval: intervalMs,         // "continuously refetch at this frequency in milliseconds" [TQ-1]
  refetchIntervalInBackground: false,  // "If set to true, the query will continue to refetch while their tab/window is in the background" [TQ-1]
})
```

The default `refetchOnWindowFocus` refetches on return [TQ-1].

| Screen | Interval | What it watches |
|---|---|---|
| Vendor order inbox | 5 s | The vendor's `placed` orders, plus `paid` orders waiting for pickup |
| Any other `/vendor` page | 5 s while `orderingNow` is not empty or `openCount` is above 0 (01 §5.5), otherwise on focus only | The same `view=open` list, for the new-order alert only |
| Staff delivery console | 5 s | Deliveries in `needs_staff` (every `staff_maxim` delivery waits there, 00 §4) |
| Consumer order page, waiting for the payment page or payment | 3 s, for up to 2 minutes | §2.3, §2.4.6 |
| Consumer order page, delivery active | 10 s (01 §5.4, 02 P8) | The delivery status and rider |

**Only while the page is visible:**
- `document.visibilityState` is `hidden` when "the document's tab [is] in the background or part of a window that is minimized, or because the device's screen is off" [MDN-2].
- TanStack's background rule stops the interval then [TQ-1]. Browsers also throttle timers in background tabs [MDN-2].

**The readiness strip** (02 P6) sits at the top of the inbox and shows three things the vendor needs to be alerted, each with an icon and a word:
- **Sound.** Browsers block sound until "The user has interacted with the site", and a blocked `play()` rejects with `NotAllowedError` [MDN-1]. So the strip shows **Turn on sound**. Tapping it creates and resumes one `AudioContext` for the app session, plays the **test chime**, and asks "Did you hear it?" with **Yes** and **No**. **No** shows "Turn up the volume. On iPhone, also turn off silent mode."
  - **To verify on real phones:** on iPhone, sound made with the Web Audio API is expected to follow the ring/silent switch, so a phone on silent plays nothing even after the tap. The test chime is how the vendor finds out at the booth. If testing confirms it, the fix to try is setting the page's audio session to playback where Safari supports it.
  - The choice is remembered in `localStorage`, but the tap is still needed after each page load (**(inferred)** from [MDN-1]). The context survives moves between vendor pages, which are client-side, so one tap covers the whole vendor area until a reload.
  - After a call, a lock or a long time in the background, the context can be `suspended` (or `interrupted` on iPhone). The page calls `resume()` when it becomes visible and on the next tap. If the context stays suspended, the strip shows "Sound off" with the button again.
- **Screen.** The **Keep screen on** switch calls `navigator.wakeLock.request('screen')`. The browser releases the lock whenever the page is hidden, so while the switch is on the page asks again on every `visibilitychange` to visible. If the API is missing or the request is refused, the strip reads "Screen may sleep".
- **Connection.** "Offline" after two failed refreshes in a row (02 §3.6).

**What a new order does** (new = an order id not in the previous result; the first load sets the baseline without sound):
- **Full-screen alert** (00 §2, like a food-delivery partner app's new order screen): it covers the whole page on the inbox or any other `/vendor` page, so nothing under it moves (02 §3.2, §3.7). It shows the order summary (`ORD-0012`, "New order"), the items with quantities, the goods total ("₱450", brief §4 money format), the countdown to `accept_by` (5 minutes, "Answer in 4:48", from `serverTime`), a large **Accept** and a **Decline** in the thumb zone, and **Not now**, which closes it to the inbox without answering. It is a modal `role="alertdialog"`, announced once per order, taking focus while open and returning it on close (02 §3.6), with the 44 px touch targets of the repo rules (CLAUDE.md, Mobile-First). With `prefers-reduced-motion` it fades in and out instead of sliding (02 §3.7). Several new orders show one at a time ("1 of 2"). After **Not now** it opens again only for an order id not seen before.
- **"Order accepted" confirmation:** **Accept** is one tap, then the same full-screen frame shows "Order accepted", the item list, "Set the items aside until [time]" (from `payMinutes`, 01 §5.5), and **Undo** with a visible 10-second count. The accept request waits for the count (01 §5.5) and the confirmation then closes. A refused accept ("This order was just canceled.") shows in it with **Close**.
- **Title badge:** `document.title = "(n) New order · Creavent"` (02 P6), where n is the count of `placed` orders. It resets when n is 0.
- **Sound:** made with the Web Audio API (oscillators, no audio file), at full volume, because a flea market is loud:
  - **New order:** three rising tones over about 1.5 seconds. It repeats every 30 seconds while any order is `placed` (proposed).
  - **Paid:** one lower tone, about 0.4 seconds, played once, so the vendor can tell "something to answer" from "get it ready" by ear.
  - **Test chime:** the new-order chime, played once.
- **Vibration:** where `navigator.vibrate` exists, a pattern of three pulses (300 ms on, 150 ms off) with the new-order chime. It needs the same earlier tap. **To verify on real phones:** Android Chrome is expected to vibrate. iPhones are expected not to vibrate for web pages (Safari has no `navigator.vibrate`), so sound and the full-screen alert are all an iPhone vendor gets.
- **Every vendor page:** the vendor area's layout runs the same hook on every `/vendor` page (the table above), so the full-screen alert, title, chime and vibration work on Products, Applications and the rest during an ordering window. The readiness strip is on the inbox only.
- The staff console gets the same badge and sound for new deliveries to book and new `needs_staff`, with a banner over its list in space kept for it, not the full-screen alert: that is for the vendor's phone at the booth (00 §2).

**The consumer's accepted chime** (02 P5, P7). The **Place order** tap is a user gesture, so the checkout creates and resumes the `AudioContext` then, and the order page it opens can play sound with no extra button. When a refresh first shows the order `accepted`, the page plays two rising tones once, announces the change (02 §3.6), and sets the title to "(1) Pay for ORD-0042 · Creavent". After a reload the context is gone, so the waiting panel shows **Turn on sound** (with the same test chime). The same iPhone silent switch caveat applies (to verify on real phones).

**Load:** one small authenticated `GET` per open vendor page every 5 seconds, only while it is visible and the vendor has a market ordering now or an open order. The endpoints return only the open orders (01 defines them).

**shortcut:** polling alerts only while a vendor page is open and the screen is on [MDN-2]. A locked phone gets the email only. Upgrade when vendors miss orders in the pilot (H3's expiry share): Web Push through a service worker. On iPhone it works only for Home Screen web apps on iOS 16.4 or later, and "A web app that has been added to the Home Screen can request permission to receive push notifications" [WK-1]. Push and SMS are out of the prototype (00 §3).

### 8.2 Emails at every step

Every email goes through the outbox in the transaction of the change (`apps/api/src/notifications/outbox.service.ts:23-32`). The new values in `NotificationType` (`apps/api/prisma/schema.prisma:865-889`) are 01's 12 (01 §7), each with a template in `apps/api/src/notifications/templates/render-email.tsx:18` ("One template per notification type"). Copy is 02's. "Staff" means `STAFF_ALERT_EMAILS`, or every user with `users.is_admin` when it is empty (00 §4).

| Type | To | When |
|---|---|---|
| `order_placed` | Vendor, consumer | Order placed. Shows `accept_by` |
| `order_accepted` | Consumer | Vendor accepted. Link to the order page, `pay_by` |
| `order_declined` | Consumer | Vendor declined, with the reason |
| `order_expired` | Consumer, vendor | No answer by `accept_by` |
| `order_canceled` | The other side: the vendor when the consumer cancels, the consumer when the vendor cancels, both when staff or the system cancel (01 §7) | A `placed` or `accepted` order is canceled (00 §4) |
| `order_paid` | Consumer (receipt), vendor ("ORD-0042 is paid: get it ready", 02 §5) | The payment's `pay` (`applyMayaPayment`, 01 §3.3) |
| `order_payment_expired` | Consumer, vendor ("Put the items back.", 02 §5) | §2.5 |
| `staff_alert`, reason `to_book` | Staff | A `staff_maxim` delivery is created |
| `staff_alert`, reason `needs_staff` | Staff | Any other move to `needs_staff` (§3.6), except when staff took it over themselves |
| `delivery_rider_assigned` | Consumer, vendor (rider name and plate, so the vendor knows who to hand over to) | `rider_assigned` |
| `delivery_picked_up` | Consumer | `picked_up` |
| `order_completed` | Consumer, vendor | `delivered` |
| `order_failed` | Consumer (with "This was a test payment, so no money moved"), vendor | Staff close the order as failed (01 §3.2) |
| `staff_alert`, reasons `payment_problem` and `late_payment` | Staff | §2.2 (checkout couldn't be created), §2.4.4 (amount mismatch; payment for a closed order) |

## 9. Secrets and config

**Where they live:**
- Locally in `apps/api/.env`, with commented entries added to `apps/api/.env.example`, in the style of the email block (`apps/api/.env.example:4-9`).
- On Render, in environment groups, one per environment: "secret values are added to this group in the Render Dashboard and never committed" (`render.yaml:116-123`, `docs/architecture.md:220`).
- The shared group `creavent-staging-secrets` is also read by the web service (`render.yaml:40`). So payment and courier secrets go in a new group, `creavent-staging-provider-secrets`, attached to the API and worker only. This follows the worker-only group's reason: "Kept out of the shared group so the web app and API can't read the dumps" (`render.yaml:124-129`).

Production deployment is out of the prototype (00 §3), so this is only for staging when the team decides to deploy (04 §2).

| Variable | Read by | Value | Notes |
|---|---|---|---|
| `PAYMENTS_MODE` | API, worker | `test` | 00 §4. Anything else refuses to start (§2.7) |
| `MAYA_PUBLIC_KEY` | API (Pay creates the checkout) | `pk-...`, Sandbox Party 2's published key [MY-1] | Must look like `pk-...` (§2.7). Public test key, but config: never in code |
| `MAYA_SECRET_KEY` | API (check, cancel, Pay), worker (check, cancel at `pay_by`), the webhook script | `sk-...`, Sandbox Party 2's published key [MY-1] | Must look like `sk-...` (§2.7) |
| `MAYA_API_BASE` | API, worker | Unset (`https://pg-sandbox.paymaya.com`) | Optional. Anything but the sandbox origin is refused, except a loopback address for the end-to-end test's local fake (§2.7) |
| `ORDER_PAY_MINUTES`, `ORDER_PAY_EXTENSION_MINUTES` | API, worker | `10`, `5` | 00 §4. At most 45 and 15, so the window stays inside a checkout's hour |
| `DELIVERY_PROVIDER` | API, worker | Unset (`test_courier`, B8) | 00 §4. `staff_maxim` and `grabexpress` allowed, `maxim_business` refused (§6), `test_courier` only in test mode (§3.8) |
| `TEST_COURIER_STEP_SECONDS` | Worker (the API when it runs the jobs) | Unset (60) | §3.8. A whole number from 1 to 3600 |
| `DELIVERY_BASE_FEE` | API | `50` (00 §4 starting value, from the fare research) | What the first `DELIVERY_BASE_KM` cost in the `staff_maxim` quote (§3.1, 01 §8, 04 §5 Q6). A bad value turns ordering off, never the API (01 §8) |
| `DELIVERY_BASE_KM` | API | `2` | Kilometres included in the base fee |
| `DELIVERY_PER_KM` | API | `7` | Each kilometre after the base distance |
| `DELIVERY_ROAD_FACTOR` | API | `1.4`, calibrated against real fares (§4.3) | Turns straight-line distance into an estimate of road distance |
| `DELIVERY_MIN_FEE` | API | `50` | The lowest fee charged |
| `DELIVERY_MAX_KM` | API | `15` | Longer trips can't be ordered, with either provider (01 §5.8) |
| `DELIVERY_ROUND_TO` | API | `5` | 00 §4. The fee is rounded up to the nearest ₱5 |
| `STAFF_ALERT_EMAILS` | API, worker | Empty (every admin) | 00 §4. Who gets `staff_alert` (§8.2) |
| `GRABEXPRESS_CLIENT_ID` | API (quote), worker | Sandbox OAuth client id | From the GrabPlatform Dashboard [GE-1] |
| `GRABEXPRESS_CLIENT_SECRET` | API, worker | Sandbox OAuth client secret | |
| `GRABEXPRESS_WEBHOOK_SECRET` | API | A random string (`openssl rand -base64 32`, as `.env.example:11-13` suggests for the auth secret) | Given to Grab as the webhook `Authorization` value (§7.5) |

**Not variables:**
- the GrabExpress base URL (hard-coded sandbox, §7.1)
- a webhook secret: Maya signs with RSA, and its two sandbox signing keys are constants in code (§2.4.2)
- the payment methods: Maya's create has no field for them (§2.6)
- polling intervals (constants, §8.1)
- any Maxim credential: the `staff_maxim` account stays on the staff member's phone (§4.5)
- `MAXIM_WEB_*`: nothing, it is on hold (§5)

New config keys are read in `appConfig()` (`apps/api/src/config.ts:3-30`), with defaults where the table gives one.

## 10. Testing

The repo's rule is tests first (CLAUDE.md, Test-Driven Development), with Vitest and Testcontainers for integration (`docs/architecture.md:244-252`).

### 10.1 Fakes

| Fake | Replaces | How |
|---|---|---|
| `FakeMaya` (`apps/api/test/integration/fake-maya.ts`) | The Maya client (`createCheckout`, `getPayment`, `findByReference`, `cancelPayment`) | In memory, as the sandbox behaved on 2026-11-29: a new checkout is `PENDING_TOKEN`, cancel works only before payment starts, failed and cancelled are final, a reference can make two checkouts. Helpers `pay(id, method)`, `set(id, status)`, and `nextCreate = 'error' \| 'timeout'` (a timeout creates the checkout first). It runs the client's own input check. Injected through the `MAYA` token in every test app, so no test calls Maya |
| Test key pairs | Maya's signing keys | Webhook tests generate RSA key pairs and pass the public keys through the `MAYA_WEBHOOK_KEYS` token, because Maya's example signature doesn't verify (§2.4.2) |
| `e2e/fake-maya.ts` | Maya's API and hosted page, for the Playwright test | A local HTTP server the API reaches through `MAYA_API_BASE=http://127.0.0.1:<port>`, and a browser route that answers for `payments-web-sandbox.maya.ph`, so the test never opens Maya's page (§2.6) |
| `FakeDeliveryProvider` (`apps/api/test/integration/fake-delivery-provider.ts`, B8) | `test_courier` in the registry | Scripted outcomes per call (`booked`, `retry`, `needs_staff`, throw, a delay so two runs overlap), scripted refresh updates and cancel answers, and a call log. Passed to `createTestApp` for the API's registry and straight to the job functions |
| `FakeGrabHttp` | `fetch` inside the real GrabExpress client | For the client's own unit tests: token caching, `401` refresh, the unclear-outcome cancel-by-merchant path, status mapping |
| `MemoryStorage` | R2 | Already exists (`apps/api/test/integration/memory-storage.ts:4-38`) |

The worker handlers (`createCheckoutJob`, `bookDeliveryJob`, `refreshDeliveries`) are plain functions taking `(prisma, deps, data)`. Tests call them directly, as `outbox.int-spec.ts` calls `deliverEmail` (`apps/api/test/integration/outbox.int-spec.ts:1-30`).

### 10.2 Webhook signature tests (unit and integration)

- Our flatten gives exactly Maya's documented step 8 string for its example payload. Nulls, empty strings, arrays and objects are skipped; arrays are indexed; booleans and zero are kept.
- A payload signed with either test key passes. Another key (as a production-signed webhook would be), a changed body, a missing header, no nonce or `v1`, or a timestamp more than 5 minutes off (including one in seconds by mistake) gets `401` and changes nothing.
- A signed event for a checkout that isn't ours gets `200`, and nothing is stored.
- Grab: a missing or wrong `Authorization` gets `401`, and the right one gets `204`.

### 10.3 Idempotency tests

- The same Maya event sent twice: one `paid` change and one `order_paid` email pair (B6 adds: one delivery row). The second answer is `200`.
- A webhook plus the check for the same payment: one `paid` change.
- An amount mismatch leaves the order `accepted` and queues one `staff_alert` (reason `payment_problem`), not one per check.
- Pay twice on an open checkout: one create, the same URL. A second tap while the first create is still at Maya (a reference with no checkout, set in the last 15 seconds): `409` "Your payment is already being prepared". A create that timed out: the next Pay finds it by reference, cancels it, and makes a new one with a new reference.
- A signed webhook whose body says paid while Maya says otherwise: one read of Maya, and nothing is marked paid. A `PAYMENT_SUCCESS` without `isPaid: true` is not paid.
- A checkout held as `failed` that Maya later reads as paid: kept at `pay_by`. A paid amount that never matched: the order ends after the grace, with the one staff alert.
- A failed attempt, then Try again: a new checkout with a new reference; a word about the old one changes nothing.
- A Grab webhook sent twice with the same status and timestamp: one `delivery_events` row and one email. An older status after a newer one: no status change.
- Expiry with cancel refused and a paid checkout: the order ends `paid`, not `payment_expired`.
- Expiry with cancel refused and a payment still authenticating: the order stays `accepted`; once the fake fails it, the next run expires it.
- A consumer cancel while a payment is processing: refused, and the order stays `accepted`. Once paid: refused, and the order is `paid`.

### 10.4 Never double-book

- Two `bookDeliveryJob` runs started together on one `pending` delivery: exactly one `provider.book` call (the fake's log).
- A run that finds `status = booking`: zero `book` calls, and the delivery is `needs_staff` with the "interrupted" error.
- Inserting a second active `deliveries` row for one order fails on the partial unique index (01 §2.10).
- `book` returning `retry` three times: three calls, then `needs_staff`, with no fourth call even though pg-boss would retry.
- The Grab client on a timeout: it calls cancel-by-merchant-order-id for `ORD-0001-1`. On `404`, the next attempt uses `ORD-0001-2`. On `409`, `needs_staff`.
- A stray Grab webhook (unknown `deliveryID`, matching `merchantOrderID`): a cancel is queued, and the real delivery is unchanged.
- A rebook to `staff_maxim` while the GrabExpress booking's cancel fails: refused, and no new row is made.
- Two staff pressing **Take this delivery** on one delivery: one `200`, one `409`.
- A `staff_maxim` (manual) delivery: it goes to `needs_staff` at once, no `book-delivery` job is queued, and `book`, `refresh` and `cancel` are never called.
- **As built (B8, `delivery-booking.int-spec.ts`):** a paid order queues one `book-delivery` job keyed to its delivery; two runs at once make one `book` call; a retry then a booking; three retries then `needs_staff` with one alert and no fourth call; an interrupted `booking` and an unclear answer go to `needs_staff`; a booking that comes back after the delivery went to staff is canceled at the courier; refresh walks forward a step at a time and ignores late and equal updates; delivered completes the order with its emails; the "no rider" fallback; Book it by hand instead, with the courier's cancel first and refused when it says no or after pickup; staff steps refused while the courier has it; a courier's failure or cancel handed to staff; a delivery whose job is gone handed over after 10 minutes, and one whose job still waits left alone; and H4 counting the test courier as booked without staff. The test courier's own rules are unit tests (`provider.spec.ts`).

### 10.5 Live-key refusal

- `assertPaymentsTestMode`, unit:
  - `PAYMENTS_MODE=live` throws
  - `MAYA_API_BASE` of `pg.maya.ph` or `pg.paymaya.com` (any case, any path) throws, naming production
  - any other host, `http` on the sandbox host, a look-alike host, a user in the URL, or a private address throws
  - the default and a loopback address pass
  - keys of the wrong shape throw; sandbox-shaped keys, trimmed, and unset keys pass
- The Maya client refuses to send with production's host, any other host, live mode or no keys, even if called directly.
- A create answer whose payment page is outside the sandbox hosts throws, and nothing is stored.
- `DELIVERY_PROVIDER=maxim_business` throws at start.

### 10.6 Manual checks (staging or a tunnel, recorded in the phase PR)

1. Register the staging webhook on Party 2 (§2.4.1), pay once with a test card or the Maya Wallet test account: our log shows the webhook's signature passed (or why not). Save its headers and body as the fixture (§12). Only by hand in a normal browser, and stop if a CAPTCHA appears.
2. One payment each with a success card, a 3DS card, the Maya Wallet test account, and a declined card followed by Try again.
3. One order left to reach `pay_by`: the order ends `payment_expired`, and the checkout reads `PAYMENT_CANCELLED`.
4. Grab sandbox: one quote and one booking for Davao coordinates, then the states through the developer console (§7.7). Record the real `amount` units and whether `sender.email` is needed.

### 10.7 Web (Vitest and Testing Library, `apps/web/package.json:35-50`)

- A refetch that brings a new `placed` order opens the full-screen alert (an `alertdialog` with the items, total, countdown, Accept, Decline and Not now) and updates the title to "(1) New order · Creavent". **Not now** closes it with no request, and it doesn't reopen for the same order.
- The first load doesn't play a sound.
- **Turn on sound** shows until tapped. A mocked `AudioContext` in `suspended` shows it again. Tapping it plays the test chime and asks "Did you hear it?"; **No** shows the volume and silent mode hint.
- With `document.visibilityState` mocked to `hidden`, no refetch happens.
- The new-order chime repeats every 30 seconds while an order is `placed` and stops when none is; `navigator.vibrate` is called when it exists and skipped when it doesn't.
- With **Keep screen on** on, a `visibilitychange` to visible requests the wake lock again; a missing `navigator.wakeLock` shows "Screen may sleep".
- A non-inbox vendor page with `orderingNow` not empty opens the full-screen alert for a new order; with it empty and no open order, it doesn't poll.
- Accept shows the full-screen "Order accepted" confirmation with the items and a visible 10-second Undo count, and waits 10 seconds before the request; **Undo** sends none; `pagehide` sends it at once.
- Two failed refetches in a row show the warning bar; one doesn't.

## 11. Issues with 00-overview

1. **No way out of `needs_staff`.** Settled in 00 §4.
2. **`order_payments` lacks `checkout_url`.** Settled in 00 §4 (with `order_id` unique).
3. **No table for payment webhook events.** Settled in 00 §4 (`payment_webhook_events`).
4. **`deliveries.order_id` should be unique.** Settled in 00 §4: at most one active delivery per order, so it is not unique overall. 01 §2.11 has the `delivery_events` columns.
5. **"Evidence files" on `delivery_events`.** Settled in 00 §4 (at most one evidence file per row).
6. **No config key for the `staff_maxim` delivery fee.** Settled in 00 §4 (Delivery fee: the distance formula and its `DELIVERY_*` keys).
7. **`order_payment_status.failed` has no natural trigger.** Settled in 00 §4.
8. **Snapshot contents aren't named.** §4 of 00 lists `pickup_snapshot` and `dropoff_snapshot` but not their keys. 01 §9.2 names them (pickup: `shopName`, `vendorName`, `vendorPhone`, `slotLabel` with the section, `eventName`, `venueName`, `addressLine`, `city`, `province`, `latitude`, `longitude`, `entryNotes`; drop-off: `label`, `recipientName`, `phone`, `addressLine`, `barangay`, `city`, `latitude`, `longitude`, `notes`), and §4.2 uses those keys.
9. **Venue coordinates are optional.** Settled in 00 §4 (ordering needs them).
10. **The spec file table.** Settled in 00 §5.
11. **`docs/architecture.md` says no job expires anything, and no polling.** Settled in 00 §4 (base rules the prototype changes).

Open questions from this file are in `04-build-plan-and-designs.md` §5. The unknowns in §12 are not founder questions: testing (§10.6) or the provider contacts (§13) answer them.

## 12. Unknowns

**Maya:**
- Whether the RSA v1 scheme verifies a **real** sandbox webhook with our flatten (number rendering, arrays, nulls): Maya's own example fails against its published keys (§2.4.2). The first real webhook settles it.
- Whether Maya keeps one webhook per event name per merchant, and what a second `POST` with the same name does (§2.4.1).
- Whether cancel is refused during `FOR_AUTHENTICATION`, `AUTHENTICATING` and `PAYMENT_PROCESSING` (§2.5).
- Whether Google Pay on the sandbox page always uses Google's test environment (§2.6).
- Whether a sandbox QR Ph code scanned by a real banking app can move money (§2.6).
- Whether a failed payment can be retried within the same checkout (docs say failure is final, §2.3).
- Whether Maya checks that `items` add up to `totalAmount` (we check it ourselves, §2.2).
- The production API host (`pg.maya.ph` against `pg.paymaya.com`) and the live payment page host. Both production API hosts are refused (§2.7).
- The shape of `errorMessage` on a failed payment.

**Grab:**
- Where the sandbox webhook URL and credentials are entered.
- Whether webhooks are retried.
- Quote validity time and `amount` units.
- Whether `sender.email` is truly required.
- How sandbox states are advanced.
- How CASHLESS is billed.
- Whether `policy: 'exclusive'` exists in pg-boss 12.38.2 (§3.4, a check of our own dependency).

**Maxim:** everything in §4.1 marked not found, and all of §6.

## 13. What needs a person to contact Maya, Grab or Maxim

| Who | Ask |
|---|---|
| **Maya** (business.signup@maya.ph, business.support@maya.ph [MY-23, MY-17]), founders only | 1. **Founder decision:** stay on the shared sandbox keys (no account; payments readable by other key holders; webhooks unreliable) or get private sandbox keys (Maya Business Manager with KYC and SEC papers, or Maya Manager 1.0, about a week) [MY-22, MY-23, MY-24]. 2. Whether Google Pay and QR Ph on a sandbox page can ever move real money (§2.6). 3. Why the "Webhook Security" example signature doesn't verify against the published keys (§2.4.2) |
| **Grab** (GrabExpress Business PIC, Slack group per [GE-1]) | 1. Sandbox access: an OAuth client, and where to set the sandbox webhook URL and `Authorization` value. 2. **Production access for Davao City** (`DVO`) with INSTANT and BIKE (research §3). 3. How CASHLESS is billed to our account, quote validity, and the units of `amount`. 4. Size, weight and distance limits for our contract. 5. Whether one partner account may book pickups from many third-party vendors at a venue (research §3, "Only the couriers can answer") |
| **Maxim Davao office** (davao@taximaxim.com from a search snippet, and the Submit inquiry form on delivery.taximaxim.com, research §5.8) | 1. Whether the business delivery service or MaximMerchant runs in Davao City, for third-party pickups at booths, through an API or a merchant dashboard (§6). 2. Who pays, and tracking links. 3. Until then, for `staff_maxim`: can one named person's account book many deliveries for others, can a corporation hold an account, and do non-food parcels and card payment work in Davao (§4.5) |

A person makes these contacts in a normal browser or by email. No AI tool opens taximaxim.com pages (research §5.8).

## 14. Sources

All read on 2026-11-29. Maya's reference pages give their markdown (with each endpoint's OpenAPI definition) when `.md` is added to the URL.

| Id | URL | What it gave |
|---|---|---|
| MY-1 | https://developers.maya.ph/reference/sandbox-credentials-and-cards | The shared Sandbox Party keys ("for public use"), test cards, the Maya Wallet test accounts |
| MY-2 | https://developers.maya.ph/reference/api-environments | Sandbox and production API and payment page hosts, webhook source IPs |
| MY-4 | https://developers.maya.ph/reference/basic-authentication | Basic auth with the key as the username, the default sandbox keys, distinct keys per environment |
| MY-5 | https://developers.maya.ph/reference/createv1checkout | Create checkout: fields, amounts in pesos, no expiry field, "1 hour from Creation and 15 mins from Authentication start", live cards don't work on sandbox |
| MY-6 | https://developers.maya.ph/reference/accept-one-time-payment-using-maya-checkout | Which key for which call, `checkoutId` is the payment id, valid for 1 hour, cancel before authentication |
| MY-7 | https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout | Events, payload equals the GET Payment answer, HTTPS on 443, answer within 5 seconds, 4 attempts |
| MY-8 | https://developers.maya.ph/reference/webhook-security | Signature v1 (RSA-SHA256, flatten, nonce), the millisecond timestamp, the sandbox signing keys, IPs, dedupe by id and status |
| MY-9 | https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout | Status meanings, failed and cancelled are final, "Do not rely on redirect URLs" |
| MY-10 | https://developers.maya.ph/reference/getpaymentviapaymentid-1 | `GET /payments/v1/payments/{id}`, the PaymentResponse schema, the status enum |
| MY-12 | https://developers.maya.ph/reference/getpaymentviarequestreferencenumber-1 | `GET /payments/v1/payment-rrns/{rrn}`, an array |
| MY-13 | https://developers.maya.ph/reference/cancelv1paymentviaidviapostmethod | `POST /payments/v1/payments/{id}/cancel` |
| MY-14 | https://developers.maya.ph/reference/createv1webhook-1 | Create, list, update and delete webhooks, one call per event name |
| MY-15 | https://developers.maya.ph/reference/testing-and-validating-your-maya-checkout-integration | How to simulate each outcome, Back to Merchant, only Maya Wallet in sandbox, QR Ph needs the sandbox app |
| MY-16 | https://developers.maya.ph/page/full-list-of-mock-cards | The full test card list |
| MY-17 | https://developers.maya.ph/reference/voids-and-refunds | Void and refund windows, enabled by a Relationship Manager, business.support@maya.ph |
| MY-20 | https://developers.maya.ph/reference/limits-on-api-requests | 200 requests a second, the webhook retry schedule |
| MY-22 | https://developers.maya.ph/reference/getting-started-in-maya-checkout-maya-business-manager | Business Manager sign-up is production only, with KYC |
| MY-23 | https://developers.maya.ph/reference/getting-started-in-maya-checkout-maya-manager-1 | Maya Manager 1.0 sandbox access through business.signup@maya.ph, about a week |
| MY-24 | https://developers.maya.ph/docs/applications-management-tool-in-maya-business-manager | Sandbox keys for functional unit testing, from Business Manager |
| MY-29 | https://developers.maya.ph/reference/google-pay | Google Pay test environment with the sandbox |
| MY-30 | https://developers.maya.ph/reference/other-payment-errors | On a system error or timeout, check by reference before retrying a create |
| MY-34 | https://github.com/PayMaya/wc-paymaya-payment-gateway | Maya's WooCommerce plugin: replaces a webhook of the same name, the void and refund paths |

PayMongo, the first choice in this file, is replaced. Its research and sources stay in this file's history (`git log -p -- docs/event-shop/03-payments-and-delivery.md`). The delivery and alert sources:

| Id | URL | What it gave |
|---|---|---|
| GE-1 | https://developer.grab.com/docs/grab-express/ | Everything in §7: auth, URLs, endpoints, fields, states, cancel rules, rate limits, go-live |
| GE-2 | https://developer.grab.com/docs/grab-express-city-codes/ | "PH, Davao, DVO" (country, city, code) |
| MX-1 | https://delivery.taximaxim.com/ (robots.txt allows all agents, checked the same day; the page was served in Russian) | Countries include the Philippines, the city list includes Davao, route links for buyers, the inquiry form fields |
| MX-2 | https://merchant-id.taximaxim.com/ (robots.txt allows all agents) | Only the title rendered for the fetch tool. Content taken from research §5.8 |
| NJ-1 | https://docs.nestjs.com/faq/raw-body | `rawBody: true`, `RawBodyRequest`, `req.rawBody` |
| PB-1 | https://pgboss.io/api/queues | Queue options and policies |
| PB-2 | https://pgboss.io/api/jobs | `send()` options, `null` on rejection |
| PB-3 | https://pgboss.io/api/workers | Handler job fields, thrown errors fail the job |
| TQ-1 | https://tanstack.com/query/v5/docs/framework/react/reference/useQuery | `refetchInterval`, `refetchIntervalInBackground`, `refetchOnWindowFocus` |
| MDN-1 | https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay | Autoplay rules, `NotAllowedError` |
| MDN-2 | https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API | `visibilityState`, screen off counts as hidden, timer throttling |
| WK-1 | https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ (2023-02-16) | Web Push on iOS 16.4 for Home Screen web apps |

Maxim's terms (Public Offer, T&C) and taximaxim.com's robots.txt are cited from the feasibility check in research §5.8, which read them on 2026-11-29. They were not re-read for this file.
