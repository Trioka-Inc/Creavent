import { z } from 'zod';
import { appConfig, assertPaymentsTestMode, type AppConfig } from '../config.js';
import { Prisma } from '../generated/prisma/client.js';

export class MayaError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`Maya answered ${status}`);
  }
}

// The hosted payment page in the sandbox: the documented host, and the one the sandbox answered with on
// 2026-11-29 (https://developers.maya.ph/reference/api-environments; 03 §2.2).
const SANDBOX_PAGE_HOSTS = ['payments-web-sandbox.paymaya.com', 'payments-web-sandbox.maya.ph'];

// The PaymentResponse of GET /payments/v1/payments/{id}, which webhooks carry too
// (https://developers.maya.ph/reference/getpaymentviapaymentid-1). The amount is a string in the sandbox's
// answers and a number in the schema, so both are read.
export const mayaPaymentSchema = z.object({
  id: z.string().min(1),
  status: z.string().min(1),
  isPaid: z.boolean(),
  amount: z.union([z.string(), z.number()]),
  currency: z.string(),
  requestReferenceNumber: z.string().optional(),
  fundSource: z.object({ type: z.string().optional() }).nullish(),
});
export type MayaPayment = z.infer<typeof mayaPaymentSchema>;

// Failed, cancelled and expired are final for that checkout: a retry needs a new one (03 §2.4.6).
export const MAYA_OVER = ['PAYMENT_FAILED', 'AUTH_FAILED', 'PAYMENT_CANCELLED', 'PAYMENT_EXPIRED', 'PAYMENT_INVALID', 'ACCOUNT_ABUSE'];

// What a Maya status means for the order (03 §2.4.6). An unknown status counts as in progress, so items are
// never released on a status we don't understand.
export function mayaOutcome(status: string): 'paid' | 'open' | 'in_progress' | 'over' {
  if (status === 'PAYMENT_SUCCESS') return 'paid';
  if (status === 'PENDING_TOKEN' || status === 'PENDING_PAYMENT') return 'open';
  if (MAYA_OVER.includes(status)) return 'over';
  return 'in_progress';
}

export type CheckoutInput = {
  // A fresh UUID per checkout: shared sandbox keys let other key holders read payments by reference (03 §2.2).
  requestReferenceNumber: string;
  totalAmount: string;
  items: { name: string; quantity: number; amount: string; totalAmount: string }[];
  redirectUrl: { success: string; failure: string; cancel: string };
  metadata: Record<string, string>;
};

const PESOS = /^\d+\.\d{2}$/;

// Throws unless every amount is pesos with 2 decimals, each item is its price times its quantity, and the
// items add up to the total. Maya doesn't say it checks this (03 §2.2), so we do, before any request.
export function checkCheckoutInput(input: CheckoutInput) {
  const amounts = [input.totalAmount, ...input.items.flatMap((i) => [i.amount, i.totalAmount])];
  if (!amounts.every((a) => PESOS.test(a))) throw new Error('Maya amounts are pesos with 2 decimals, for example "1290.00"');
  const total = new Prisma.Decimal(input.totalAmount);
  if (!total.gt(0)) throw new Error('A checkout total must be above 0');
  for (const i of input.items) {
    if (!new Prisma.Decimal(i.amount).mul(i.quantity).eq(i.totalAmount)) throw new Error(`Item "${i.name}" total is not its price times its quantity`);
  }
  const sum = input.items.reduce((s, i) => s.add(i.totalAmount), new Prisma.Decimal(0));
  if (!sum.eq(total)) throw new Error(`Items add up to ${sum.toFixed(2)}, not the total ${input.totalAmount}`);
}

// Maya Checkout in its sandbox only (03 §2). HTTP Basic with the key as the username and an empty password
// (https://developers.maya.ph/reference/basic-authentication): the public key to create a checkout, the
// secret key for everything else.
export function mayaClient(config: AppConfig = appConfig()) {
  async function call(path: string, key: 'public' | 'secret', method: 'GET' | 'POST', body?: unknown) {
    // Defence in depth: the guard runs at start, and again before every request.
    assertPaymentsTestMode(config);
    const value = (key === 'public' ? config.mayaPublicKey : config.mayaSecretKey).trim();
    if (!config.mayaPublicKey.trim() || !config.mayaSecretKey.trim()) throw new Error('Set MAYA_PUBLIC_KEY and MAYA_SECRET_KEY (Maya sandbox keys) to take test payments');
    const res = await fetch(new URL(path, config.mayaApiBase.trim()), {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${value}:`).toString('base64')}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      // Our choice, not Maya's: a timed-out create is looked up by its reference before another one (03 §2.2).
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
  }

  const payment = async (path: string, method: 'GET' | 'POST') => {
    const { status, body } = await call(path, 'secret', method);
    const parsed = mayaPaymentSchema.safeParse(body);
    if (status !== 200 || !parsed.success) throw new MayaError(status, body);
    return parsed.data;
  };

  return {
    // False while the keys are unset: Pay answers 503 before it stores anything.
    configured: Boolean(config.mayaPublicKey.trim() && config.mayaSecretKey.trim()),

    // POST /checkout/v1/checkouts (https://developers.maya.ph/reference/createv1checkout). No buyer and no
    // expiry field: a checkout lives 1 hour, and the pay_by job cancels it sooner (03 §2.5).
    async createCheckout(input: CheckoutInput) {
      checkCheckoutInput(input);
      const { status, body } = await call('/checkout/v1/checkouts', 'public', 'POST', {
        totalAmount: { value: input.totalAmount, currency: 'PHP' },
        requestReferenceNumber: input.requestReferenceNumber,
        items: input.items.map((i) => ({ name: i.name, quantity: String(i.quantity), amount: { value: i.amount }, totalAmount: { value: i.totalAmount } })),
        redirectUrl: input.redirectUrl,
        metadata: input.metadata,
      });
      const created = z.object({ checkoutId: z.string().min(1), redirectUrl: z.string() }).safeParse(body);
      if (status !== 200 || !created.success) throw new MayaError(status, body);
      // Second guard: Maya's sandbox and production keys look alike, so a payment page outside the sandbox
      // means the keys or the host are not the sandbox's. Stored as returned, never built (03 §2.2).
      const page = URL.parse(created.data.redirectUrl);
      if (page?.protocol !== 'https:' || !SANDBOX_PAGE_HOSTS.includes(page.hostname)) {
        throw new Error(`Maya answered with a payment page outside its sandbox (${page?.hostname ?? 'not a URL'}). The prototype never takes real payments`);
      }
      return created.data;
    },

    // GET /payments/v1/payments/{id}: the checkout id is the payment id (03 §2.4.6).
    getPayment: (id: string) => payment(`/payments/v1/payments/${encodeURIComponent(id)}`, 'GET'),

    // GET /payments/v1/payment-rrns/{rrn}: Maya has no idempotency key, so a create that may have gone
    // through is looked up by its reference first (https://developers.maya.ph/reference/other-payment-errors).
    async findByReference(rrn: string) {
      const { status, body } = await call(`/payments/v1/payment-rrns/${encodeURIComponent(rrn)}`, 'secret', 'GET');
      if (status === 404) return [];
      const parsed = z.array(mayaPaymentSchema).safeParse(body);
      if (status !== 200 || !parsed.success) throw new MayaError(status, body);
      return parsed.data;
    },

    // POST /payments/v1/payments/{id}/cancel, "before it is authenticated or paid". 400 means it can't be
    // cancelled now (already ended, paid, or in progress): the caller reads the payment (03 §2.5).
    async cancelPayment(id: string) {
      const { status, body } = await call(`/payments/v1/payments/${encodeURIComponent(id)}/cancel`, 'secret', 'POST');
      if (status === 200) return 'cancelled' as const;
      if (status === 400) return 'refused' as const;
      throw new MayaError(status, body);
    },

    // The webhook endpoints (https://developers.maya.ph/reference/getv1webhooks-1), for the register script.
    async listWebhooks() {
      const { status, body } = await call('/payments/v1/webhooks', 'secret', 'GET');
      if (status === 404) return [];
      const parsed = z.array(z.object({ id: z.string(), name: z.string(), callbackUrl: z.string() })).safeParse(body);
      if (status !== 200 || !parsed.success) throw new MayaError(status, body);
      return parsed.data;
    },

    async createWebhook(name: string, callbackUrl: string) {
      const { status, body } = await call('/payments/v1/webhooks', 'secret', 'POST', { name, callbackUrl });
      const parsed = z.object({ id: z.string(), name: z.string(), callbackUrl: z.string() }).safeParse(body);
      if (status !== 200 || !parsed.success) throw new MayaError(status, body);
      return parsed.data;
    },
  };
}

export type Maya = ReturnType<typeof mayaClient>;
