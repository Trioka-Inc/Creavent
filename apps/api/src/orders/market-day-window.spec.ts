import { marketDayWindow, orderNumber } from '@creavent/shared';

// The ordering window (docs/event-shop/00-overview.md §4, 01-data-and-api.md
// §5.8): Lanang Holiday Flea, Fri Dec 18 to Sun Dec 20, 3 PM to 11 PM daily,
// so with a 60-minute cutoff the last orders are at 10 PM.
describe('marketDayWindow', () => {
  const schedule = { startsAt: '2026-12-18T15:00:00+08:00', endsAt: '2026-12-20T23:00:00+08:00' };
  const at = (iso: string, cutoff = 60) => marketDayWindow(schedule, new Date(iso), cutoff);
  const instant = (iso: string) => new Date(iso);

  it('is closed the day before the first day, opening on the first day', () => {
    expect(at('2026-12-17T16:00:00+08:00')).toEqual({ open: false, reason: 'not_a_market_day', nextOpensAt: instant('2026-12-18T15:00:00+08:00') });
  });

  it('is closed before the opening hour, opening that afternoon', () => {
    expect(at('2026-12-19T14:59:00+08:00')).toEqual({ open: false, reason: 'before_opening', nextOpensAt: instant('2026-12-19T15:00:00+08:00') });
  });

  it('opens at the opening hour and says until when', () => {
    expect(at('2026-12-19T15:00:00+08:00')).toEqual({ open: true, closesAt: instant('2026-12-19T22:00:00+08:00') });
  });

  it('is open one minute before the cutoff, on a middle day', () => {
    expect(at('2026-12-19T21:59:00+08:00')).toMatchObject({ open: true });
  });

  it('closes at the cutoff and opens again the next day', () => {
    expect(at('2026-12-19T22:00:00+08:00')).toEqual({ open: false, reason: 'after_cutoff', nextOpensAt: instant('2026-12-20T15:00:00+08:00') });
  });

  it('after the cutoff on the last day has no next opening', () => {
    expect(at('2026-12-20T22:30:00+08:00')).toEqual({ open: false, reason: 'after_cutoff', nextOpensAt: null });
  });

  it('after closing and the day after the last day are closed for good', () => {
    expect(at('2026-12-20T23:30:00+08:00')).toMatchObject({ open: false, nextOpensAt: null });
    expect(at('2026-12-21T16:00:00+08:00')).toEqual({ open: false, reason: 'not_a_market_day', nextOpensAt: null });
  });

  it('uses the Manila date, not UTC: 7 AM Manila on the 18th is 11 PM UTC on the 17th', () => {
    // Manila 2026-12-18 07:00 is a market day before opening, while its UTC date is the 17th.
    expect(at('2026-12-17T23:00:00Z')).toMatchObject({ open: false, reason: 'before_opening' });
  });

  it('with a cutoff of 0 takes orders until the closing hour', () => {
    expect(at('2026-12-19T22:59:00+08:00', 0)).toMatchObject({ open: true, closesAt: instant('2026-12-19T23:00:00+08:00') });
    expect(at('2026-12-19T23:00:00+08:00', 0)).toMatchObject({ open: false, reason: 'after_cutoff' });
  });
});

describe('orderNumber', () => {
  it('pads to four digits and grows past them', () => {
    expect(orderNumber(42)).toBe('ORD-0042');
    expect(orderNumber(12345)).toBe('ORD-12345');
  });
});
