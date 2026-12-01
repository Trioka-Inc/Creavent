import { endOfManilaDay } from '@creavent/shared';

// "Sold out today" lasts until the next midnight in Asia/Manila (UTC+8 all
// year), whatever the server's time zone (docs/event-shop/02-flows-and-pages.md P2).
describe('endOfManilaDay', () => {
  const at = (iso: string) => endOfManilaDay(new Date(iso)).toISOString();

  it('is the coming midnight in Manila for any time during the day', () => {
    for (const time of ['18:40:00', '23:30:00', '23:59:59']) {
      expect(at(`2026-12-19T${time}+08:00`)).toBe(new Date('2026-12-20T00:00:00+08:00').toISOString());
    }
  });

  it('is the next midnight, not the one just passed, at and after midnight', () => {
    expect(at('2026-12-20T00:00:00+08:00')).toBe(new Date('2026-12-21T00:00:00+08:00').toISOString());
    expect(at('2026-12-20T00:30:00+08:00')).toBe(new Date('2026-12-21T00:00:00+08:00').toISOString());
  });

  it('crosses into the next year', () => {
    expect(at('2026-12-31T23:30:00+08:00')).toBe(new Date('2027-01-01T00:00:00+08:00').toISOString());
  });
});
