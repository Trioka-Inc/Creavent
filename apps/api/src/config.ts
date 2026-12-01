import { Prisma } from './generated/prisma/client.js';
import type { DeliveryFeeConfig } from './orders/delivery-fee.js';

// Maya Checkout's sandbox API (https://developers.maya.ph/reference/api-environments).
export const MAYA_SANDBOX_API = 'https://pg-sandbox.paymaya.com';

// Platform values (data model §5.11). Environment variables with defaults, so
// changing one needs a deploy, not a code change.
export function appConfig() {
  return {
    // The web app's origin. Links in emails point here, and /api/* on it
    // reaches this API (docs/architecture.md §4.3).
    webUrl: process.env.WEB_URL ?? 'http://localhost:3100',
    // Shared with the web app, which refreshes cached public pages when the
    // API asks with it (decision Q1). Unset: no refresh is asked for.
    revalidateSecret: process.env.REVALIDATE_SECRET ?? '',
    // The API also runs the worker's jobs, for hosts without background
    // workers (Render's free plan, docs/deploy-free.md).
    runWorkerInApi: process.env.RUN_WORKER_IN_API === 'true',
    // Most database connections Prisma and pg-boss each open. Empty: the
    // library default (10 each). Supabase's free pooler has 15 in all.
    // Public proxies in front of the API that add their own address to
    // X-Forwarded-For (2: Vercel and Render's edge, docs/deploy-free.md). Empty: 0, as before.
    trustedProxyHops: process.env.TRUSTED_PROXY_HOPS ?? '',
    // TEMPORARY: logs the shape of each X-Forwarded-For chain at debug level, to set TRUSTED_PROXY_HOPS.
    logForwardedFor: process.env.LOG_FORWARDED_FOR === 'true',
    databasePoolMax: process.env.DATABASE_POOL_MAX ?? '',
    bossPoolMax: process.env.BOSS_POOL_MAX ?? '',
    // LocationIQ Autocomplete for the map's place search (docs/deploy-free.md). Empty: no search box.
    locationiqKey: process.env.LOCATIONIQ_KEY ?? '',
    termsVersion: process.env.TERMS_VERSION ?? '2026-11-12',
    privacyVersion: process.env.PRIVACY_VERSION ?? '2026-11-12',
    // Placeholder until the support address exists (development plan §9).
    supportEmail: process.env.SUPPORT_EMAIL ?? 'support@creavent.example',
    minimumAge: Number(process.env.MINIMUM_AGE ?? 18),
    // Days after an event (or its cancellation) that payment records and
    // application documents are kept (spec §6.7). Placeholder until the legal review.
    proofRetentionDays: Number(process.env.PROOF_RETENTION_DAYS ?? 90),
    // Hours a vendor has to pay after a slot is assigned, for new events (data model §5.11).
    defaultPaymentDeadlineHours: Number(process.env.DEFAULT_PAYMENT_DEADLINE_HOURS ?? 24),
    // Addresses outside these cities can't be used (docs/prototype/00-overview.md §4).
    // Each city needs its barangays in apps/api/data/barangays.geojson.
    deliveryAreaCities: (process.env.DELIVERY_AREA_CITIES ?? 'Davao City').split(',').map((s) => s.trim()).filter(Boolean),
    // The distance-based delivery fee (docs/prototype/00-overview.md §4, Delivery fee). Starting values from the fare research,
    // calibrated with staff's Maxim quotes. Strings, so they become Prisma.Decimal without passing through a float.
    deliveryBaseFee: process.env.DELIVERY_BASE_FEE ?? '50',
    deliveryBaseKm: process.env.DELIVERY_BASE_KM ?? '2',
    deliveryPerKm: process.env.DELIVERY_PER_KM ?? '7',
    // Turns straight-line distance into an estimate of road distance. Calibrated against real fares (B7).
    deliveryRoadFactor: process.env.DELIVERY_ROAD_FACTOR ?? '1.4',
    deliveryMinFee: process.env.DELIVERY_MIN_FEE ?? '50',
    // Longer trips can't be ordered. Road km.
    deliveryMaxKm: process.env.DELIVERY_MAX_KM ?? '15',
    // The fee is rounded up to the nearest multiple of this, in pesos.
    deliveryRoundTo: process.env.DELIVERY_ROUND_TO ?? '5',
    // Test mode only: the API and worker refuse to start otherwise (03-payments-and-delivery.md §2.7).
    paymentsMode: process.env.PAYMENTS_MODE ?? 'test',
    // Maya Checkout in its sandbox (03 §2). Maya's shared sandbox keys are public, but they are config:
    // set them in the environment, never in code. Unset: the app starts and Pay answers 503.
    mayaPublicKey: process.env.MAYA_PUBLIC_KEY ?? '',
    mayaSecretKey: process.env.MAYA_SECRET_KEY ?? '',
    // Pinned to the sandbox by assertPaymentsTestMode. Only the end-to-end test's local fake changes it.
    mayaApiBase: process.env.MAYA_API_BASE ?? MAYA_SANDBOX_API,
    // Shown on the Policy tab of an organizer's first event (spec §3.7).
    examplePolicyText:
      process.env.EXAMPLE_POLICY_TEXT ??
      [
        'Pay your slot fee within 24 hours of being assigned a slot. Unpaid slots may be given to another vendor.',
        'If you withdraw 7 or more days before the event, we refund 50% of your fee. Within 7 days, fees are not refundable.',
        'If we cancel the event, you get a full refund within 5 days.',
      ].join('\n\n'),
    // Non-food first: products in these categories can't be ordered
    // (docs/prototype/00-overview.md §4).
    orderExcludedCategorySlugs: (process.env.ORDER_EXCLUDED_CATEGORY_SLUGS ?? 'food-and-drinks').split(',').map((s) => s.trim()).filter(Boolean),
    // Time the vendor has to answer an order (Glenn, 00 §4).
    orderAcceptMinutes: Number(process.env.ORDER_ACCEPT_MINUTES ?? 5),
    // Time the consumer has to pay after acceptance, and the one extension offered in its last minute (00 §4, payment window).
    orderPayMinutes: Number(process.env.ORDER_PAY_MINUTES ?? 10),
    orderPayExtensionMinutes: Number(process.env.ORDER_PAY_EXTENSION_MINUTES ?? 5),
    // Who gets staff alerts (late payments, payment problems). Empty: every admin (00 §4).
    staffAlertEmails: (process.env.STAFF_ALERT_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    // No new orders this long before the market closes for the day.
    orderCutoffMinutes: Number(process.env.ORDER_CUTOFF_MINUTES ?? 60),
    // Proposed (CR-10). Applied to the goods subtotal, not to delivery. A
    // string, so it becomes a Decimal without passing through a float.
    orderCommissionRate: process.env.ORDER_COMMISSION_RATE ?? '0.10',
    // Which provider new deliveries use, and so how the fee is set. maxim_business is reserved. The prototype
    // is test-only, so the test courier books on its own unless staff_maxim is chosen (03 §3.8).
    deliveryProvider: process.env.DELIVERY_PROVIDER ?? 'test_courier',
    // Seconds between the test courier's steps: rider assigned, picked up, delivered (03 §3.8).
    testCourierStepSeconds: Number(process.env.TEST_COURIER_STEP_SECONDS ?? 60),
  };
}

export type AppConfig = ReturnType<typeof appConfig>;

// Refuses values the prototype can't run with, before anything is served
// (docs/prototype/01-data-and-api.md §8). Later phases add their keys here.
export function assertOrderConfig(config: AppConfig = appConfig()) {
  if (config.deliveryAreaCities.length === 0) throw new Error('DELIVERY_AREA_CITIES needs at least one city, for example "Davao City"');
  trustedProxyHops(config);
  const bad: string[] = [];
  const minutes = (value: number, key: string, min: number, max: number) => {
    if (!Number.isInteger(value) || value < min || value > max) bad.push(`${key} must be a whole number from ${min} to ${max}`);
  };
  minutes(config.orderAcceptMinutes, 'ORDER_ACCEPT_MINUTES', 1, 60);
  minutes(config.orderCutoffMinutes, 'ORDER_CUTOFF_MINUTES', 0, 240);
  // Together at most 60: a Maya checkout lives 1 hour from its creation, which is after acceptance (03 §2.2).
  minutes(config.orderPayMinutes, 'ORDER_PAY_MINUTES', 1, 45);
  minutes(config.orderPayExtensionMinutes, 'ORDER_PAY_EXTENSION_MINUTES', 0, 15);
  // numeric(5,4) on the order: 0 up to, not including, 1, with at most 4 places.
  if (!/^0(\.\d{1,4})?$/.test(config.orderCommissionRate.trim())) bad.push('ORDER_COMMISSION_RATE must be a decimal from 0 to below 1, with at most 4 places');
  if (config.deliveryProvider === 'maxim_business') bad.push('DELIVERY_PROVIDER: maxim_business is reserved and not built yet');
  else if (!['test_courier', 'staff_maxim', 'grabexpress'].includes(config.deliveryProvider)) bad.push('DELIVERY_PROVIDER must be test_courier, staff_maxim or grabexpress');
  else if (config.deliveryProvider === 'test_courier' && config.paymentsMode !== 'test') bad.push('DELIVERY_PROVIDER: test_courier runs in test mode only');
  minutes(config.testCourierStepSeconds, 'TEST_COURIER_STEP_SECONDS', 1, 3600);
  if (bad.length) throw new Error(bad.join('. '));
  assertPaymentsTestMode(config);
}

// The prototype never takes real money (CLAUDE.md, 00-overview §2; 03 §2.7). Maya's sandbox and production
// keys look alike (pk-, sk-), so the guard pins the sandbox API host instead of a key prefix. Unset keys are
// allowed, so local runs start without Maya; the client refuses to send without them.
export function assertPaymentsTestMode(config: AppConfig = appConfig()) {
  if (config.paymentsMode !== 'test') throw new Error('PAYMENTS_MODE must be test: the prototype never takes real payments');
  const base = URL.parse(config.mayaApiBase.trim());
  if (base && ['pg.maya.ph', 'pg.paymaya.com'].includes(base.hostname)) {
    throw new Error(`MAYA_API_BASE is Maya's production API (${base.hostname}). The prototype only uses the sandbox, ${MAYA_SANDBOX_API}`);
  }
  if (!base || !isMayaApiBase(base)) throw new Error(`MAYA_API_BASE must be ${MAYA_SANDBOX_API} (or a loopback address for the local fake Maya)`);
  const shape = (value: string, prefix: string, key: string) => {
    if (value.trim() && !new RegExp(`^${prefix}-[A-Za-z0-9]+$`).test(value.trim())) throw new Error(`${key} must look like a Maya key (${prefix}-...)`);
  };
  shape(config.mayaPublicKey, 'pk', 'MAYA_PUBLIC_KEY');
  shape(config.mayaSecretKey, 'sk', 'MAYA_SECRET_KEY');
}

// The sandbox origin exactly, or, outside production, plain http on a loopback host: the end-to-end test's
// local fake, which can never reach Maya's production.
export function isMayaApiBase(url: URL) {
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return false;
  if (url.protocol === 'https:') return url.host === new URL(MAYA_SANDBOX_API).host;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) && process.env.NODE_ENV !== 'production';
}

export function trustedProxyHops(config: AppConfig = appConfig()) {
  const value = config.trustedProxyHops.trim();
  if (!value) return 0;
  if (!/^[0-5]$/.test(value)) throw new Error('TRUSTED_PROXY_HOPS must be a whole number from 0 to 5');
  return Number(value);
}

// The connection caps, or undefined for the library default. A bad value stops the process at start.
export function databasePoolMax(config: AppConfig = appConfig()) {
  const read = (value: string, key: string) => {
    if (!value.trim()) return undefined;
    if (!/^[1-9]\d*$/.test(value.trim())) throw new Error(`${key} must be a whole number above 0`);
    return Number(value.trim());
  };
  return { prisma: read(config.databasePoolMax, 'DATABASE_POOL_MAX'), boss: read(config.bossPoolMax, 'BOSS_POOL_MAX') };
}

// Parses the DELIVERY_* fee keys and never throws: a bad value turns ordering off (answers 503), never
// the API (00-overview.md §4, "Missing fee config never stops the app"; 01-data-and-api.md §8).
export function deliveryFeeConfig(config: AppConfig = appConfig()): { available: true; config: DeliveryFeeConfig } | { available: false; reasons: string[] } {
  const reasons: string[] = [];
  const read = (value: string, key: string, valid: (n: Prisma.Decimal) => boolean, rule: string) => {
    const n = /^\d+(\.\d+)?$/.test(value.trim()) ? new Prisma.Decimal(value.trim()) : null;
    if (n && valid(n)) return n;
    reasons.push(`${key} ${rule}`);
    return null;
  };
  const aboveZero = (n: Prisma.Decimal) => n.gt(0);
  const parsed = {
    baseFee: read(config.deliveryBaseFee, 'DELIVERY_BASE_FEE', aboveZero, 'must be a number above 0'),
    baseKm: read(config.deliveryBaseKm, 'DELIVERY_BASE_KM', aboveZero, 'must be a number above 0'),
    perKm: read(config.deliveryPerKm, 'DELIVERY_PER_KM', aboveZero, 'must be a number above 0'),
    roadFactor: read(config.deliveryRoadFactor, 'DELIVERY_ROAD_FACTOR', (n) => n.gte(1), 'must be at least 1'),
    minFee: read(config.deliveryMinFee, 'DELIVERY_MIN_FEE', aboveZero, 'must be a number above 0'),
    maxKm: read(config.deliveryMaxKm, 'DELIVERY_MAX_KM', aboveZero, 'must be a number above 0'),
    roundTo: read(config.deliveryRoundTo, 'DELIVERY_ROUND_TO', aboveZero, 'must be a number above 0'),
  };
  // delivery_distance_km is numeric(6,2).
  if (parsed.maxKm?.gte(10_000)) reasons.push('DELIVERY_MAX_KM must be below 10000');
  if (parsed.maxKm && parsed.baseKm && parsed.maxKm.lte(parsed.baseKm)) reasons.push('DELIVERY_MAX_KM must be above DELIVERY_BASE_KM');
  if (reasons.length) return { available: false, reasons };
  return { available: true, config: parsed as DeliveryFeeConfig };
}
