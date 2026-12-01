import { Prisma } from '../generated/prisma/client.js';
import { computeDeliveryFee, type DeliveryFeeConfig } from './delivery-fee.js';

const d = (value: string) => new Prisma.Decimal(value);

// docs/event-shop/00-overview.md §4 starting values, passed in, never read from the environment.
const prototype: DeliveryFeeConfig = {
  baseFee: d('50'),
  baseKm: d('2'),
  perKm: d('7'),
  roadFactor: d('1.4'),
  minFee: d('50'),
  maxKm: d('15'),
  roundTo: d('5'),
};

const venue = { latitude: 7.0731, longitude: 125.6128 };

// A drop-off due north of the venue whose straight-line distance times the road factor is roadKm.
// Along a meridian the haversine distance is the radius times the latitude difference.
function north(roadKm: number, roadFactor = 1.4) {
  return { latitude: venue.latitude + (roadKm / roadFactor / 6371) * (180 / Math.PI), longitude: venue.longitude };
}

describe('computeDeliveryFee (01-data-and-api.md §5.8)', () => {
  it.each([
    [2, '50.00'],
    [5, '75.00'],
    [8, '95.00'],
    [12, '120.00'],
    [15, '145.00'],
  ])('charges the 00-overview worked example for %d road km: %s', (roadKm, fee) => {
    const result = computeDeliveryFee(venue, north(roadKm), prototype);

    expect(result).toMatchObject({ inRange: true, basis: 'formula' });
    expect(result.distanceKm.toFixed(2)).toBe(`${roadKm}.00`);
    if (result.inRange) expect(result.fee.toFixed(2)).toBe(fee);
  });

  it('charges the minimum fee when the formula gives less', () => {
    const cheap = { ...prototype, baseFee: d('20'), roadFactor: d('1') };

    const short = computeDeliveryFee(venue, north(3, 1), cheap);
    const long = computeDeliveryFee(venue, north(10, 1), cheap);

    expect(short.inRange && short.fee.toFixed(2)).toBe('50.00');
    expect(long.inRange && long.fee.toFixed(2)).toBe('80.00'); // 20 + 7 x 8 = 76, rounded up
  });

  it('rounds the fee up to DELIVERY_ROUND_TO, never down, and keeps an exact multiple', () => {
    const perPeso = { ...prototype, perKm: d('1'), roadFactor: d('1'), maxKm: d('100') };

    const sixtyOne = computeDeliveryFee(venue, north(13, 1), perPeso);
    const sixtyFive = computeDeliveryFee(venue, north(17, 1), perPeso);

    expect(sixtyOne.inRange && sixtyOne.fee.toFixed(2)).toBe('65.00');
    expect(sixtyFive.inRange && sixtyFive.fee.toFixed(2)).toBe('65.00');
  });

  it('is in range at exactly DELIVERY_MAX_KM and refuses 0.01 km over it', () => {
    const atMax = computeDeliveryFee(venue, north(15), prototype);
    const over = computeDeliveryFee(venue, north(15.01), prototype);

    expect(atMax.inRange).toBe(true);
    expect(over).toEqual({ inRange: false, distanceKm: d('15.01') });
  });

  it('charges the base fee for identical points', () => {
    const result = computeDeliveryFee(venue, venue, prototype);

    expect(result.distanceKm.toFixed(2)).toBe('0.00');
    expect(result.inRange && result.fee.toFixed(2)).toBe('50.00');
  });

  it('uses the haversine on a 6,371 km sphere, times the road factor', () => {
    const wide = { ...prototype, roadFactor: d('1'), maxKm: d('1000') };
    const origin = { latitude: 0, longitude: 0 };

    expect(computeDeliveryFee(origin, { latitude: 1, longitude: 0 }, wide).distanceKm.toFixed(2)).toBe('111.19');
    expect(computeDeliveryFee(origin, { latitude: 0, longitude: 1 }, wide).distanceKm.toFixed(2)).toBe('111.19');
    // Same latitude: 2R asin(cos 60° sin 0.5°) = 55.597 km.
    expect(computeDeliveryFee({ latitude: 60, longitude: 0 }, { latitude: 60, longitude: 1 }, wide).distanceKm.toFixed(2)).toBe('55.60');
    expect(computeDeliveryFee(origin, { latitude: 1, longitude: 0 }, { ...wide, roadFactor: d('2') }).distanceKm.toFixed(2)).toBe('222.39');
  });

  it('throws on a missing pin instead of quoting a NaN fee as in range', () => {
    expect(() => computeDeliveryFee({ latitude: Number.NaN, longitude: 125.6 }, venue, prototype)).toThrow('pin');
  });

  it('works the fee out from the distance rounded to 2 decimals', () => {
    // 2.004 km rounds to 2.00, inside the base distance. Unrounded it would add 0.4 x 100 = 40 centavos, and round up to 51.
    const steep = { ...prototype, perKm: d('100'), roadFactor: d('1'), roundTo: d('1') };

    const result = computeDeliveryFee(venue, north(2.004, 1), steep);

    expect(result.distanceKm.toFixed(2)).toBe('2.00');
    expect(result.inRange && result.fee.toFixed(2)).toBe('50.00');
  });
});
