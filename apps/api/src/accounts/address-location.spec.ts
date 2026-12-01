import { BadRequestException } from '@nestjs/common';
import { barangayAt, locatePin } from './address-location.js';

// Points checked against a second simplification of the same PSA and NAMRIA
// boundaries (faeldon/philippines-json-maps hires), which agrees on each.
describe('barangayAt', () => {
  it('gives the barangay, its 10-digit PSGC code and the city of a pin inside it', () => {
    expect(barangayAt(7.06, 125.59)).toEqual({ barangay: 'Matina Crossing', barangayPsgcCode: '1130700075', city: 'Davao City' });
    expect(barangayAt(7.11, 125.62)).toEqual({ barangay: 'Buhangin', barangayPsgcCode: '1130700021', city: 'Davao City' });
    expect(barangayAt(7.19, 125.45)).toEqual({ barangay: 'Calinan', barangayPsgcCode: '1130700026', city: 'Davao City' });
  });

  it('gives one of the two barangays for a pin on the line between them', () => {
    expect(['Buhangin', 'Cabantian']).toContain(barangayAt(7.114787, 125.625667)?.barangay);
    // Exactly on the Alambre and Tagluno line, between two corners: floating-
    // point maths missed it (found by the PR's verifier).
    expect(['Alambre', 'Tagluno']).toContain(barangayAt(7.065276, 125.458682)?.barangay);
  });

  it('counts a pin on the city edge as inside the city', () => {
    // Colosas's northern corner is the northernmost point of Davao City.
    expect(barangayAt(7.565447, 125.543605)?.barangay).toBe('Colosas');
    expect(barangayAt(7.5655, 125.543605)).toBeNull();
  });

  it('gives nothing for a pin in the sea or on Samal', () => {
    expect(barangayAt(7.0, 125.65)).toBeNull();
    expect(barangayAt(7.08, 125.72)).toBeNull();
  });
});

describe('locatePin', () => {
  it('answers the barangay, city and Plus Code of a pin in a delivery city', () => {
    expect(locatePin({ latitude: 7.06, longitude: 125.59 }, ['Davao City'])).toEqual({
      barangay: 'Matina Crossing',
      barangayPsgcCode: '1130700075',
      city: 'Davao City',
      // Google's reference encoder (js/src/openlocationcode.js) gives the same.
      plusCode: '6QV73H6R+22',
    });
  });

  it('refuses a pin outside the delivery cities', () => {
    expect(() => locatePin({ latitude: 7.08, longitude: 125.72 }, ['Davao City'])).toThrow(
      new BadRequestException('We deliver in Davao City only for now'),
    );
    expect(() => locatePin({ latitude: 7.06, longitude: 125.59 }, ['Tagum City'])).toThrow('We deliver in Tagum City only for now');
  });
});
