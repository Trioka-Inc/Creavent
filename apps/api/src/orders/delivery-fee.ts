import { Prisma } from '../generated/prisma/client.js';

// The DELIVERY_* values, parsed by deliveryFeeConfig() in config.ts.
export type DeliveryFeeConfig = {
  baseFee: Prisma.Decimal;
  baseKm: Prisma.Decimal;
  perKm: Prisma.Decimal;
  roadFactor: Prisma.Decimal;
  minFee: Prisma.Decimal;
  maxKm: Prisma.Decimal;
  roundTo: Prisma.Decimal;
};

type Pin = { latitude: number; longitude: number };

const EARTH_RADIUS_KM = 6371;

function haversineKm(a: Pin, b: Pin) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// The distance-based delivery fee (docs/event-shop/00-overview.md §4, Delivery fee; 01-data-and-api.md §5.8).
// Only the haversine uses floats. The fee comes from the distance rounded to 2 decimals, so a stored
// delivery_distance_km always gives back its stored fee.
export function computeDeliveryFee(venue: Pin, dropoff: Pin, config: DeliveryFeeConfig) {
  const distanceKm = new Prisma.Decimal(haversineKm(venue, dropoff)).mul(config.roadFactor).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  // A NaN would pass the range check below and quote a NaN fee.
  if (!distanceKm.isFinite()) throw new Error('computeDeliveryFee needs both pins as numbers');
  if (distanceKm.gt(config.maxKm)) return { inRange: false as const, distanceKm };
  const formula = Prisma.Decimal.max(config.baseFee.add(config.perKm.mul(Prisma.Decimal.max(0, distanceKm.sub(config.baseKm)))), config.minFee);
  const fee = formula.div(config.roundTo).ceil().mul(config.roundTo);
  // unrounded: the fee before it is rounded up, which the test courier charges as its fare (03 §3.8).
  return { inRange: true as const, distanceKm, fee, unrounded: formula, basis: 'formula' as const };
}
