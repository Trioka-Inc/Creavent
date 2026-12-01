import { plusCode } from './plus-code.js';

// The 10-digit rows of Google's test vectors (test_data/encoding.csv in
// google/open-location-code, Apache-2.0), plus Davao pins checked against
// Google's reference encoder.
describe('plusCode', () => {
  it.each([
    [20.3700625, 2.7821875, '7FG49QCJ+2V'],
    [47.0000625, 8.0000625, '8FVC2222+22'],
    [-41.2730625, 174.7859375, '4VCPPQGP+Q9'],
    [-89.9999375, -179.9999375, '22222222+22'],
    [1.2, 3.4, '6FH56C22+22'],
    [35.6, 3.033, '8F75J22M+26'],
    [90, 1, 'CFX3X2X2+X2'],
    [7.07, 125.61, '6QV73JC6+22'],
    [7.114787, 125.625667, '6QV74J7G+W7'],
  ])('encodes %f, %f as %s', (latitude, longitude, code) => {
    expect(plusCode(latitude, longitude)).toBe(code);
  });
});
