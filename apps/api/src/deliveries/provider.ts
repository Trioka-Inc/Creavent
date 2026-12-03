import { appConfig, deliveryFeeConfig } from '../config.js';
import type { DeliveryProvider as DeliveryProviderName, DeliveryStatus } from '../generated/prisma/client.js';
import { computeDeliveryFee, type DeliveryFeeConfig } from '../orders/delivery-fee.js';
import { grabExpress, type GrabExpressCredentials } from './grabexpress.js';

// The delivery provider interface (docs/event-shop/03-payments-and-delivery.md §3.1).

export type { DeliveryProviderName, DeliveryStatus };

export type Place = {
  name: string; // pickup: the shop name; dropoff: the recipient's name
  contactName: string; // pickup: the vendor's name; dropoff: the recipient's name
  phone: string; // stored as +639000000000
  addressLine: string;
  barangay: string | null;
  city: string;
  latitude: number; // numeric(9,6), so 6 decimals
  longitude: number;
  // Grab's "Building name / Shop name". Pickup: `<venue name>, booth <label>`; dropoff: the address notes, first 100 characters (03 §7.2).
  keywords: string;
  note: string; // the driver note (03 §4.2)
};

export type DeliveryJob = {
  deliveryId: string;
  orderReference: string; // MKT-0001
  attempt: number; // deliveries.attempts after the claim
  // The venue: every booth of a market order shares it (05 §8.1).
  pickup: Place;
  // Each booth the rider collects from, in slot label order. Until the pickup point is decided (05 Q1).
  stops: { shopName: string; slotLabel: string; vendorName: string | null; vendorPhone: string | null; items: { name: string; quantity: number }[] }[];
  dropoff: Place;
  items: { name: string; quantity: number }[];
  goodsValue: string; // the booths' subtotals, "1250.00"
};

export type QuoteInput = Pick<DeliveryJob, 'pickup' | 'dropoff' | 'items' | 'goodsValue'>;

// refused: too far, or the courier said no (the order endpoints answer inRange: false). A thrown error is a
// provider problem (they answer 503) (01-data-and-api.md §11, orders-quote).
export type QuoteResult = { outcome: 'quoted'; amount: string; currency: 'PHP'; basis: 'formula' | 'courier_quote' } | { outcome: 'refused'; reason: string };

// What a provider reports. The worker maps it onto the deliveries row (03 §3.2). Absent fields mean "no news",
// so a late update never blanks rider details.
export type ProviderUpdate = {
  status: DeliveryStatus | null; // null: no change (for example an unknown provider status)
  externalRef?: string;
  fareAmount?: string;
  riderName?: string;
  riderPhone?: string;
  vehiclePlate?: string;
  trackingUrl?: string;
  error?: string;
  providerStatus?: string; // the provider's own word, kept in delivery_events.payload
  providerEventId?: string; // delivery_events.provider_event_id (03 §3.7)
  raw: unknown; // stored in delivery_events.payload
};

export type BookResult =
  | { outcome: 'booked'; update: ProviderUpdate }
  | { outcome: 'retry'; error: string; raw?: unknown } // the provider confirmed nothing was created
  | { outcome: 'needs_staff'; error: string; raw?: unknown }; // permanent error, or the outcome is unclear

export type CancelResult = { canceled: true } | { canceled: false; reason: string };

export interface DeliveryProvider {
  readonly name: DeliveryProviderName;
  // true: staff book it in the console (03 §4). The worker never calls book, refresh or cancel.
  readonly manual: boolean;
  quote(input: QuoteInput): Promise<QuoteResult>;
  book(job: DeliveryJob): Promise<BookResult>;
  refresh(externalRef: string): Promise<ProviderUpdate>;
  cancel(externalRef: string): Promise<CancelResult>;
}

// The distance formula's fee (01 §5.8), for the providers with no price of their own. No fee config (a bad DELIVERY_*
// key) means ordering is off (01 §8), so nothing asks for a quote then.
async function formulaQuote(input: QuoteInput, feeConfig: DeliveryFeeConfig | null): Promise<QuoteResult> {
  if (!feeConfig) throw new Error('The delivery fee config is invalid');
  const fee = computeDeliveryFee(input.pickup, input.dropoff, feeConfig);
  if (!fee.inRange) return { outcome: 'refused', reason: 'Too far for delivery from this market' };
  return { outcome: 'quoted', amount: fee.fee.toFixed(2), currency: 'PHP', basis: fee.basis };
}

// Staff book it in the Maxim app (there is no Maxim API), so nothing here calls out.
function staffMaxim(feeConfig: DeliveryFeeConfig | null): DeliveryProvider {
  const byStaff = 'staff_maxim is booked by staff';
  return {
    name: 'staff_maxim',
    manual: true,
    quote: (input) => formulaQuote(input, feeConfig),
    async book() {
      return { outcome: 'needs_staff', error: byStaff };
    },
    async refresh() {
      throw new Error(byStaff);
    },
    async cancel() {
      throw new Error(byStaff);
    },
  };
}

// A courier that isn't one, so the automatic pipeline runs end to end in the prototype (03 §3.8). It books at
// once and moves one step every stepSeconds from the booking time, which its reference carries, so it keeps no
// state. Its rider is invented. Test mode only (config.ts refuses it otherwise).
export function testCourier(feeConfig: DeliveryFeeConfig | null, options: { stepSeconds: number; now?: () => number }): DeliveryProvider {
  const now = options.now ?? Date.now;
  const steps: DeliveryStatus[] = ['booked', 'rider_assigned', 'picked_up', 'delivered'];
  // TEST-ORD-0042-<booking time in base 36>.
  const stepsSince = (ref: string) => {
    const bookedAt = /^TEST-.+-([0-9A-Z]+)$/.exec(ref)?.[1];
    if (!bookedAt) throw new Error(`Not a test courier reference: ${ref}`);
    return Math.floor((now() - parseInt(bookedAt, 36)) / (options.stepSeconds * 1000));
  };
  return {
    name: 'test_courier',
    manual: false,
    quote: (input) => formulaQuote(input, feeConfig),
    async book(job) {
      // The fallback demo: "no rider" in the address's notes for the rider (03 §3.8).
      if (/\bno rider\b/i.test(job.dropoff.note)) return { outcome: 'needs_staff', error: 'The test courier found no rider.' };
      const fee = feeConfig && computeDeliveryFee(job.pickup, job.dropoff, feeConfig);
      const fare = fee?.inRange ? fee.unrounded.toFixed(2) : undefined;
      const externalRef = `TEST-${job.orderReference}-${now().toString(36).toUpperCase()}`;
      return { outcome: 'booked', update: { status: 'booked', externalRef, fareAmount: fare, providerStatus: 'booked', raw: { externalRef, fare } } };
    },
    async refresh(externalRef) {
      const status = steps[Math.min(stepsSince(externalRef), steps.length - 1)]!;
      // A number that rings no one, like the seed's (00 §4 privacy: never a real person's).
      const rider = status === 'booked' ? {} : { riderName: 'Test Rider', riderPhone: '+639000000009', vehiclePlate: 'TEST 001' };
      return { status, ...rider, providerStatus: status, raw: { externalRef, status } };
    },
    async cancel(externalRef) {
      return stepsSince(externalRef) < 2 ? { canceled: true } : { canceled: false, reason: 'The test rider already picked it up' };
    },
  };
}

// Reserved until Maxim confirms its business delivery service works in Davao (00-overview.md §4, 03 §6).
const reserved = async (): Promise<never> => {
  throw new Error('maxim_business is reserved and not built yet');
};
const maximBusiness: DeliveryProvider = { name: 'maxim_business', manual: false, quote: reserved, book: reserved, refresh: reserved, cancel: reserved };

// DELIVERY_PROVIDER picks one for new deliveries; staff pick one when rebooking (03 §3.1).
export function deliveryProviders(deps: { feeConfig: DeliveryFeeConfig | null; grabexpress: GrabExpressCredentials; testCourierStepSeconds?: number }): Record<DeliveryProviderName, DeliveryProvider> {
  return {
    staff_maxim: staffMaxim(deps.feeConfig),
    grabexpress: grabExpress(deps.grabexpress),
    maxim_business: maximBusiness,
    test_courier: testCourier(deps.feeConfig, { stepSeconds: deps.testCourierStepSeconds ?? 60 }),
  };
}

// The registry from the config, for the API (rebook) and the worker (book and refresh).
// shortcut: no GrabExpress keys until its phase wires them; ordering answers 503 with grabexpress (01 §5.8).
export function configuredProviders(config = appConfig()) {
  const fees = deliveryFeeConfig(config);
  return deliveryProviders({ feeConfig: fees.available ? fees.config : null, grabexpress: { clientId: '', clientSecret: '' }, testCourierStepSeconds: config.testCourierStepSeconds });
}

// Tests replace the registry the way STORAGE is replaced (03 §3.1).
export const DELIVERY_PROVIDERS = Symbol('DELIVERY_PROVIDERS');
