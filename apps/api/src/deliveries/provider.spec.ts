import { Prisma } from '../generated/prisma/client.js';
import type { DeliveryFeeConfig } from '../orders/delivery-fee.js';
import { deliveryProviders, testCourier, type DeliveryJob, type Place } from './provider.js';

const d = (value: string) => new Prisma.Decimal(value);
const feeConfig: DeliveryFeeConfig = { baseFee: d('50'), baseKm: d('2'), perKm: d('7'), roadFactor: d('1.4'), minFee: d('50'), maxKm: d('15'), roundTo: d('5') };

const pickup: Place = {
  name: 'Tiangge Finds',
  contactName: 'Lola Reyes',
  phone: '+639000000001',
  addressLine: 'Sample Flea Grounds, Lot 4 Sample Road',
  barangay: null,
  city: 'Davao City',
  latitude: 7.0731,
  longitude: 125.6128,
  keywords: 'Sample Flea Grounds, booth A-12',
  note: 'Booth A-12, near the main gate. Ask for Lola.',
};
// 5 road km due north of the pickup with the 1.4 road factor.
const dropoff: Place = { ...pickup, name: 'Ana Cruz', contactName: 'Ana Cruz', latitude: 7.0731 + (5 / 1.4 / 6371) * (180 / Math.PI), keywords: 'Blue gate' };
const job: DeliveryJob = { deliveryId: 'del_1', orderReference: 'ORD-0001', attempt: 1, pickup, dropoff, items: [{ name: 'Woven tote', quantity: 2 }], stops: [], goodsValue: '900.00' };

describe('deliveryProviders (03-payments-and-delivery.md §3.1)', () => {
  const fetchMock = vi.fn();
  const providers = deliveryProviders({ feeConfig, grabexpress: { clientId: 'client', clientSecret: 'secret' } });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('registers each delivery_provider value under its own name', () => {
    expect(Object.keys(providers).sort()).toEqual(['grabexpress', 'maxim_business', 'staff_maxim', 'test_courier']);
    for (const [name, provider] of Object.entries(providers)) expect(provider.name).toBe(name);
    expect(providers.staff_maxim.manual).toBe(true);
    expect(providers.grabexpress.manual).toBe(false);
    expect(providers.test_courier.manual).toBe(false);
  });

  describe('staff_maxim', () => {
    it('quotes the distance formula fee, basis formula, with no external call', async () => {
      expect(await providers.staff_maxim.quote(job)).toEqual({ outcome: 'quoted', amount: '75.00', currency: 'PHP', basis: 'formula' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a trip over DELIVERY_MAX_KM', async () => {
      const far = { ...dropoff, latitude: 7.0731 + (15.01 / 1.4 / 6371) * (180 / Math.PI) };

      expect(await providers.staff_maxim.quote({ ...job, dropoff: far })).toEqual({ outcome: 'refused', reason: 'Too far for delivery from this market' });
    });

    it('hands every booking to staff, who book it in the Maxim app', async () => {
      expect(await providers.staff_maxim.book(job)).toEqual({ outcome: 'needs_staff', error: 'staff_maxim is booked by staff' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('has no refresh or cancel: staff update it in the console', async () => {
      await expect(providers.staff_maxim.refresh('MX-1')).rejects.toThrow('staff_maxim is booked by staff');
      await expect(providers.staff_maxim.cancel('MX-1')).rejects.toThrow('staff_maxim is booked by staff');
    });
  });

  it('keeps maxim_business reserved: every method refuses with a clear error', async () => {
    const reserved = 'maxim_business is reserved and not built yet';

    await expect(providers.maxim_business.quote(job)).rejects.toThrow(reserved);
    await expect(providers.maxim_business.book(job)).rejects.toThrow(reserved);
    await expect(providers.maxim_business.refresh('x')).rejects.toThrow(reserved);
    await expect(providers.maxim_business.cancel('x')).rejects.toThrow(reserved);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // 03-payments-and-delivery.md §3.8: books at once, then one step every TEST_COURIER_STEP_SECONDS, worked out
  // from the booking time in its reference.
  describe('test_courier', () => {
    let now = Date.UTC(2026, 11, 1, 2, 0, 0);
    const courier = testCourier(feeConfig, { stepSeconds: 60, now: () => now });
    const later = (seconds: number) => {
      now = Date.UTC(2026, 11, 1, 2, 0, 0) + seconds * 1000;
    };

    beforeEach(() => later(0));

    it('quotes the distance formula fee, basis formula, like staff_maxim', async () => {
      expect(await courier.quote(job)).toEqual({ outcome: 'quoted', amount: '75.00', currency: 'PHP', basis: 'formula' });
      expect(await courier.quote({ ...job, dropoff: { ...dropoff, latitude: 7.0731 + (15.01 / 1.4 / 6371) * (180 / Math.PI) } })).toEqual({ outcome: 'refused', reason: 'Too far for delivery from this market' });
    });

    it('books at once with a TEST- reference and the formula fee before rounding up as its fare', async () => {
      const result = await courier.book(job);

      // 5 road km: 50 + 7 x 3 = 71.00, which the fee rounds up to 75.
      expect(result).toEqual({ outcome: 'booked', update: expect.objectContaining({ status: 'booked', externalRef: expect.stringMatching(/^TEST-ORD-0001-[0-9A-Z]+$/), fareAmount: '71.00' }) });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('finds no rider when the address notes say "no rider", so staff take it (the fallback demo)', async () => {
      for (const note of ['no rider', 'Test: NO RIDER please', 'call me, no rider found']) {
        expect(await courier.book({ ...job, dropoff: { ...dropoff, note } })).toEqual({ outcome: 'needs_staff', error: 'The test courier found no rider.' });
      }
      expect((await courier.book({ ...job, dropoff: { ...dropoff, note: 'No riders park here, use the side gate' } })).outcome).toBe('booked');
    });

    it('moves one step a minute from the booking: rider assigned, picked up, delivered, then stays delivered', async () => {
      const result = await courier.book(job);
      const ref = result.outcome === 'booked' ? result.update.externalRef! : '';
      const statusAt = async (seconds: number) => {
        later(seconds);
        return (await courier.refresh(ref)).status;
      };

      expect(await statusAt(0)).toBe('booked');
      expect(await statusAt(59)).toBe('booked');
      expect(await statusAt(60)).toBe('rider_assigned');
      expect(await statusAt(120)).toBe('picked_up');
      expect(await statusAt(180)).toBe('delivered');
      expect(await statusAt(36_000)).toBe('delivered');
    });

    it('gives an invented rider with a number that rings no one, and no tracking link', async () => {
      const result = await courier.book(job);
      later(60);

      const update = await courier.refresh(result.outcome === 'booked' ? result.update.externalRef! : '');

      expect(update).toMatchObject({ status: 'rider_assigned', riderName: 'Test Rider', riderPhone: '+639000000009', vehiclePlate: 'TEST 001' });
      expect(update.trackingUrl).toBeUndefined();
      later(0);
      expect(await courier.refresh(result.outcome === 'booked' ? result.update.externalRef! : '')).not.toHaveProperty('riderName');
    });

    it('cancels before pickup, and refuses once the rider has the order', async () => {
      const result = await courier.book(job);
      const ref = result.outcome === 'booked' ? result.update.externalRef! : '';

      later(119);
      expect(await courier.cancel(ref)).toEqual({ canceled: true });
      later(120);
      expect(await courier.cancel(ref)).toEqual({ canceled: false, reason: 'The test rider already picked it up' });
    });

    it("refuses a reference that isn't the test courier's", async () => {
      await expect(courier.refresh('MX-48213')).rejects.toThrow('Not a test courier reference: MX-48213');
      await expect(courier.cancel('TEST-ORD-0001-not a time')).rejects.toThrow('Not a test courier reference');
    });
  });
});
