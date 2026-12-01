# order-payments

Paying for a consumer's order with Maya Checkout, in its sandbox only (`docs/event-shop/03-payments-and-delivery.md` §2). Not the vendor slot payments, which are in `src/applications/`.

- `maya-client.ts`: `mayaClient()`: create a checkout (public key), read a payment, find payments by reference, cancel, and list or create webhooks (secret key). Every request runs the live-key guard, and a payment page outside Maya's sandbox hosts is refused. `mayaOutcome()` groups Maya's statuses: paid, open, in progress, over.
- `maya-webhook.ts`: `verifyMayaWebhook()` (signature v1: RSA-SHA256 over the flattened, sorted payload plus the nonce, with Maya's two sandbox signing keys, and a 5-minute timestamp window) and `applyOnce()`.
- `order-payment-status.ts`: `applyMayaPayment()`, the one place a Maya answer changes a payment and its order: paid (after the amount check), failed, or a late payment.
- `checkout.ts`: `startCheckout()` (Pay and Try again), `checkPayment()`, `endCheckout()` (before a cancel and at `pay_by`), and `runPaymentJobs()`, the worker's every-minute part.
- `payments.service.ts`, `maya-webhook.controller.ts`: the Nest side, with the `MAYA` and `MAYA_WEBHOOK_KEYS` tokens that tests replace (`test/integration/fake-maya.ts`).
- `register-webhooks.ts` and `src/maya-webhooks.ts`: `pnpm --filter @creavent/api maya:webhooks register https://<web host>/api/webhooks/maya` registers our URL and never deletes or replaces another user's webhook.

The live-key guard is `assertPaymentsTestMode()` in `src/config.ts`, run at start through `assertOrderConfig()`. With Maya's shared sandbox keys, asking Maya is the main way we learn a result; the webhook is a bonus.
