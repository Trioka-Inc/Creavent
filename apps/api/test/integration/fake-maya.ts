import { randomUUID } from 'node:crypto';
import { checkCheckoutInput, MayaError, type CheckoutInput, type Maya, type MayaPayment } from '../../src/order-payments/maya-client.js';

type Checkout = { id: string; input: CheckoutInput; status: string; amount: string; currency: string; method: string | null };

// Maya Checkout in memory (docs/event-shop/03-payments-and-delivery.md §10.1): no test ever calls Maya.
// It behaves as the sandbox did on 2026-11-29: a new checkout is PENDING_TOKEN, cancel works only before
// payment starts, failed and cancelled are final, and a reference can make more than one checkout.
export class FakeMaya implements Maya {
  checkouts = new Map<string, Checkout>();
  calls: { op: 'create' | 'get' | 'find' | 'cancel'; id: string }[] = [];
  // The next create answers with an error, or creates the checkout and then times out.
  nextCreate: 'error' | 'timeout' | null = null;
  // False: as if MAYA_PUBLIC_KEY and MAYA_SECRET_KEY were unset.
  configured = true;

  async createCheckout(input: CheckoutInput) {
    checkCheckoutInput(input);
    this.calls.push({ op: 'create', id: input.requestReferenceNumber });
    if (this.nextCreate === 'error') {
      this.nextCreate = null;
      throw new MayaError(400, { code: 'PY0015', message: 'System error' });
    }
    const id = randomUUID();
    this.checkouts.set(id, { id, input, status: 'PENDING_TOKEN', amount: String(Number(input.totalAmount)), currency: 'PHP', method: null });
    if (this.nextCreate === 'timeout') {
      this.nextCreate = null;
      throw new Error('The operation was aborted due to timeout');
    }
    return { checkoutId: id, redirectUrl: `https://payments-web-sandbox.maya.ph/v2/checkout?id=${id}` };
  }

  async getPayment(id: string) {
    this.calls.push({ op: 'get', id });
    const c = this.checkouts.get(id);
    if (!c) throw new MayaError(404, { code: 'PY0009' });
    return this.payment(c);
  }

  async findByReference(rrn: string) {
    this.calls.push({ op: 'find', id: rrn });
    return [...this.checkouts.values()].filter((c) => c.input.requestReferenceNumber === rrn).map((c) => this.payment(c));
  }

  async cancelPayment(id: string) {
    this.calls.push({ op: 'cancel', id });
    const c = this.checkouts.get(id)!;
    if (c.status !== 'PENDING_TOKEN' && c.status !== 'PENDING_PAYMENT') return 'refused' as const;
    c.status = 'PAYMENT_CANCELLED';
    return 'cancelled' as const;
  }

  async listWebhooks() {
    return [];
  }

  async createWebhook(name: string, callbackUrl: string) {
    return { id: randomUUID(), name, callbackUrl };
  }

  // What a payer does on the hosted page.
  pay(id: string, method = 'paymaya') {
    Object.assign(this.checkouts.get(id)!, { status: 'PAYMENT_SUCCESS', method });
  }

  set(id: string, status: string, change: Partial<Checkout> = {}) {
    Object.assign(this.checkouts.get(id)!, { status, ...change });
  }

  // The checkout the consumer was last sent to.
  last() {
    return [...this.checkouts.values()].at(-1)!;
  }

  count(op: 'create' | 'get' | 'find' | 'cancel') {
    return this.calls.filter((c) => c.op === op).length;
  }

  // The PaymentResponse shape of research T-2: the amount as a string.
  payment(c: Checkout): MayaPayment {
    return {
      id: c.id,
      isPaid: c.status === 'PAYMENT_SUCCESS',
      status: c.status,
      amount: c.amount,
      currency: c.currency,
      requestReferenceNumber: c.input.requestReferenceNumber,
      ...(c.method ? { fundSource: { type: c.method } } : {}),
    };
  }
}
