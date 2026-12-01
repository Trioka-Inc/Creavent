import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { BookResult, DeliveryProvider, DeliveryStatus, Place, ProviderUpdate, QuoteInput } from './provider.js';

// Hard-coded: no variable can point the prototype at production (03 §7.1). The token URL is the same for both.
const SANDBOX = 'https://partner-api.grab.com/grab-express-sandbox';
const TOKEN_URL = 'https://partner-api.grab.com/grabid/v1/oauth2/token';

export type GrabExpressCredentials = { clientId: string; clientSecret: string };

// Grab's states table onto delivery_status (03 §7.6). An unknown status is no change.
const statuses: Record<string, DeliveryStatus> = {
  QUEUEING: 'booked',
  ALLOCATING: 'booked',
  PENDING_PICKUP: 'rider_assigned',
  PICKING_UP: 'rider_assigned',
  PENDING_DROP_OFF: 'picked_up',
  IN_DELIVERY: 'picked_up',
  COMPLETED: 'delivered',
  IN_RETURN: 'needs_staff',
  RETURNED: 'needs_staff',
  FAILED: 'needs_staff',
};

// The details API spells CANCELED, the webhook CANCELLED. A cancel we didn't ask for needs a person.
// refresh and parseGrabWebhook pass false; B6 maps providerStatus again with true while a staff cancel is in progress.
export function grabStatus(status: string, cancelRequested = false): DeliveryStatus | null {
  if (status === 'CANCELED' || status === 'CANCELLED') return cancelRequested ? 'canceled' : 'needs_staff';
  return statuses[status] ?? null;
}

// For the stray-booking rule (03 §7.5 step 3). Grab's three lists disagree: the cancel endpoint text says
// QUEUEING, ALLOCATING or PICKING_UP; the Cancellations table allows Allocating, Pending_PickUp and Picking_Up;
// cancel by merchant order id allows all four below. A refused cancel costs nothing (Grab answers 409), so this
// takes the union. cancel() itself never pre-checks: it trusts Grab's answer (03 §7.4).
export function grabCanCancel(status: string) {
  return ['QUEUEING', 'ALLOCATING', 'PENDING_PICKUP', 'PICKING_UP'].includes(status);
}

const webhookSchema = z.object({
  deliveryID: z.string().min(1),
  merchantOrderID: z.string().nullish(),
  timestamp: z.number().int(),
  status: z.string().min(1),
  trackURL: z.string().nullish(),
  failedReason: z.string().nullish(),
  driver: z.object({ name: z.string().nullish(), phone: z.string().nullish(), licensePlate: z.string().nullish() }).nullish(),
});

// The Tracking Webhook body (03 §7.5). Grab sends no event id, so the dedupe key is status plus timestamp (03 §3.7).
// merchantOrderId lets B6 spot a stray booking: an unknown deliveryID whose ORD-xxxx-n is ours.
export function parseGrabWebhook(body: unknown) {
  const payload = webhookSchema.parse(body);
  const update: ProviderUpdate = {
    status: grabStatus(payload.status),
    externalRef: payload.deliveryID,
    ...present({ riderName: payload.driver?.name, riderPhone: payload.driver?.phone, vehiclePlate: payload.driver?.licensePlate, trackingUrl: payload.trackURL, error: payload.failedReason }),
    providerStatus: payload.status,
    providerEventId: `webhook:${payload.status}:${payload.timestamp}`,
    raw: body,
  };
  return { deliveryId: payload.deliveryID, merchantOrderId: payload.merchantOrderID ?? null, update };
}

// Grab signs nothing: it sends the Authorization value we gave it (GRABEXPRESS_WEBHOOK_SECRET). Empty refuses all.
export function grabWebhookAuthorized(header: string | undefined, secret: string) {
  if (!secret || !header) return false;
  const given = Buffer.from(header);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Leaves out empty values, so "no news" never blanks a stored field.
function present<T extends Record<string, string | null | undefined>>(fields: T) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value)) as Partial<Record<keyof T, string>>;
}

// Grab amounts are numbers. Anything else is no amount, never "NaN" or "0.00".
function pesos(amount: unknown) {
  return typeof amount === 'number' && Number.isFinite(amount) ? amount.toFixed(2) : undefined;
}

// DVO is Grab's code for Davao ("PH, Davao, DVO", https://developer.grab.com/docs/grab-express-city-codes/).
// The delivery area is Davao City only (00 §2).
function location(place: Place) {
  return { address: `${place.addressLine}, ${place.city}`, keywords: place.keywords, cityCode: 'DVO', coordinates: { latitude: place.latitude, longitude: place.longitude } };
}

// One package with zero dimensions, as in Grab's example: products have no size or weight (03 §7.2).
// Name and description are capped at Grab's 500 characters.
function packages(input: QuoteInput, name: string) {
  // Grab requires a description, so with no item lines it repeats the name.
  const description = input.items.map((item) => `${item.quantity} x ${item.name}`).join(', ');
  return [{ name: name.slice(0, 500), description: (description || name).slice(0, 500), quantity: 1, price: Number(input.goodsValue), dimensions: { height: 0, width: 0, depth: 0, weight: 0 } }];
}

// Name split on the first space; phone without the + ("must start with country code without +").
// smsEnabled false: not supported for senders, and the prototype runs on test data.
function person(place: Place) {
  const name = place.contactName.trim();
  const space = name.indexOf(' ');
  return {
    firstName: space < 0 ? name : name.slice(0, space),
    ...(space < 0 ? {} : { lastName: name.slice(space + 1).trim() }),
    phone: place.phone.replace(/^\+/, ''),
    smsEnabled: false,
  };
}

// Thrown when no token could be had: nothing was sent to Grab, so a booking is safe to retry.
class TokenError extends Error {}

// GrabExpress in the sandbox only (03-payments-and-delivery.md §7, https://developer.grab.com/docs/grab-express/).
// One instance per process: it holds that process's token.
export function grabExpress({ clientId, clientSecret }: GrabExpressCredentials): DeliveryProvider {
  let token: { value: string; renewAt: number } | null = null;

  // "You should request token only when token expire or got 401 Unauthorized". Kept until an hour before expires_in
  // (03 §7.1), or for half its life when it lasts less than two hours.
  async function accessToken(renew: boolean, signal: AbortSignal) {
    if (!renew && token && Date.now() < token.renewAt) return token.value;
    if (!clientId || !clientSecret) throw new TokenError('Set GRABEXPRESS_CLIENT_ID and GRABEXPRESS_CLIENT_SECRET to use GrabExpress');
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'cache-control': 'no-cache', 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials', scope: 'grab_express.partner_deliveries' }),
      signal,
    }).catch((error: Error) => {
      throw new TokenError(`GrabExpress token request failed: ${error.message}`);
    });
    if (!res.ok) throw new TokenError(`GrabExpress token request answered ${res.status}`);
    const body = await res.json().catch(() => null);
    if (typeof body?.access_token !== 'string' || !body.access_token || typeof body.expires_in !== 'number') throw new TokenError('GrabExpress token answer has no access_token or expires_in');
    token = { value: body.access_token, renewAt: Date.now() + Math.max(body.expires_in - 3600, body.expires_in / 2) * 1000 };
    return token.value;
  }

  // The quote's 8 seconds is 03 §3.3 (the consumer waits). The others are our choice, well inside
  // book-delivery's expireInSeconds of 120 (03 §3.4). One deadline covers the token request, the call and its 401 retry.
  async function call(method: string, path: string, body?: unknown, timeoutMs = 30_000) {
    const signal = AbortSignal.timeout(timeoutMs);
    const send = async (renew: boolean) => {
      const bearer = await accessToken(renew, signal);
      return fetch(`${SANDBOX}${path}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    };
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    // Grab asks partners to log X-Grabkit-Grab-Requestid; it goes into delivery_events.payload (03 §7.1).
    return { status: res.status, body: json, raw: { requestId: res.headers.get('x-grabkit-grab-requestid'), status: res.status, body: json } };
  }

  const explain = (res: { status: number; body: any }) => `GrabExpress answered ${res.status}: ${typeof res.body === 'string' ? res.body : (res.body?.message ?? JSON.stringify(res.body))}`.slice(0, 500);

  // The create may have gone through. Grab doesn't dedupe ("One merchant order ID can be linked to multiple
  // active delivery IDs"), so a blind retry could book twice. Cancel whatever this attempt made first (03 §7.3).
  async function unclear(merchantOrderID: string, error: string): Promise<BookResult> {
    const handOff = `${error}. Check GrabExpress for ${merchantOrderID} before booking again.`;
    try {
      const res = await call('DELETE', `/v1/merchant/deliveries/${encodeURIComponent(merchantOrderID)}`);
      // 204: a stray booking existed and is canceled. 404: nothing was booked.
      // shortcut: after a timeout Grab may still be creating it, so a 404 here can be early (03 §7.3 marks it inferred).
      // B6's stray-webhook rule (03 §7.5) cancels such a late booking. Upgrade to a GET by merchant order id if Grab adds one.
      if (res.status === 204 || res.status === 404) return { outcome: 'retry', error, raw: res.raw };
      return { outcome: 'needs_staff', error: `${handOff} Cancel answered: ${explain(res)}`, raw: res.raw };
    } catch (cancelError) {
      return { outcome: 'needs_staff', error: `${handOff} Cancel failed: ${(cancelError as Error).message}` };
    }
  }

  return {
    name: 'grabexpress',
    manual: false,

    // No order exists yet at quote time, so the package can't carry its reference.
    async quote(input) {
      const res = await call(
        'POST',
        '/v1/deliveries/quotes',
        { serviceType: 'INSTANT', vehicleType: 'BIKE', packages: packages(input, 'Creavent order'), origin: location(input.pickup), destination: location(input.dropoff) },
        8_000,
      );
      // A 4xx about the trip (distance, city, size) is the courier saying no. Our access (401, 403) and the rate limit (429) are errors.
      if (res.status >= 400 && res.status < 500 && ![401, 403, 429].includes(res.status)) return { outcome: 'refused', reason: explain(res) };
      if (res.status !== 200) throw new Error(explain(res));
      const quote = (res.body?.quotes ?? []).find((q: any) => q.service?.type === 'INSTANT');
      if (!quote) return { outcome: 'refused', reason: 'GrabExpress gave no INSTANT quote' };
      if (quote.currency?.code !== 'PHP') throw new Error(`GrabExpress quoted in ${quote.currency?.code}, not PHP`);
      // Pesos, not centavos: inferred from Grab's example ("amount": 11 with SGD). Check the first sandbox response (03 §7.2, §10.6).
      const amount = pesos(quote.amount);
      if (!amount) throw new Error(`GrabExpress quoted no amount: ${JSON.stringify(quote.amount)}`);
      return { outcome: 'quoted', amount, currency: 'PHP', basis: 'courier_quote' };
    },

    // Errors map to BookResult as 03 §7.3 says: 429 retry, other 4xx needs_staff, anything unclear asks Grab first.
    async book(job): Promise<BookResult> {
      // One merchant order id per attempt (ORD-0001-1, ORD-0001-2), so a cancel by merchant order id targets one attempt.
      const merchantOrderID = `${job.orderReference}-${job.attempt}`;
      let res: Awaited<ReturnType<typeof call>>;
      try {
        res = await call('POST', '/v1/deliveries', {
          merchantOrderID,
          serviceType: 'INSTANT',
          vehicleType: 'BIKE',
          paymentMethod: 'CASHLESS',
          // Troika's account pays (00 §4). Grab: a RECIPIENT payer with CASHLESS is an error.
          payer: 'SENDER',
          highValue: false,
          packages: packages(job, `Order ${job.orderReference}`),
          origin: location(job.pickup),
          destination: location(job.dropoff),
          // sender.email is left out: Grab marks it required but adds "Either email or phone MUST be available" (03 §7.3).
          sender: { ...person(job.pickup), companyName: job.pickup.name, instruction: job.pickup.note.slice(0, 1000) },
          recipient: person(job.dropoff),
        });
      } catch (error) {
        if (error instanceof TokenError) return { outcome: 'retry', error: error.message };
        return unclear(merchantOrderID, `GrabExpress create failed: ${(error as Error).message}`);
      }
      if (res.status === 200 && typeof res.body?.deliveryID === 'string') {
        const update: ProviderUpdate = {
          status: grabStatus(res.body.status) ?? 'booked',
          externalRef: res.body.deliveryID,
          ...present({ fareAmount: pesos(res.body.quote?.amount), trackingUrl: res.body.trackingURL }),
          providerStatus: res.body.status,
          raw: res.raw,
        };
        return { outcome: 'booked', update };
      }
      // That a 429 means the request wasn't taken is inferred (03 §7.3).
      if (res.status === 429) return { outcome: 'retry', error: explain(res), raw: res.raw };
      // A 5xx ("You may retry the request"), or a 200 without a deliveryID, may still have booked.
      if (res.status >= 500 || res.status === 200) return unclear(merchantOrderID, explain(res));
      return { outcome: 'needs_staff', error: explain(res), raw: res.raw };
    },

    async refresh(externalRef) {
      const res = await call('GET', `/v1/deliveries/${encodeURIComponent(externalRef)}`);
      if (res.status !== 200) throw new Error(explain(res));
      const body = res.body;
      return {
        status: grabStatus(body.status),
        ...present({ fareAmount: pesos(body.quote?.amount), riderName: body.courier?.name, riderPhone: body.courier?.phone, vehiclePlate: body.courier?.vehicle?.licensePlate, trackingUrl: body.trackingURL, error: body.advanceInfo?.failedReason }),
        providerStatus: body.status,
        providerEventId: `refresh:${body.status}`,
        raw: res.raw,
      };
    },

    async cancel(externalRef) {
      const res = await call('DELETE', `/v1/deliveries/${encodeURIComponent(externalRef)}`);
      if (res.status === 204) return { canceled: true };
      if (res.status === 404 || res.status === 409) return { canceled: false, reason: explain(res) };
      throw new Error(explain(res));
    },
  };
}
