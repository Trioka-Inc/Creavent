// The 10-digit Plus Code (Open Location Code) of a point, a cell of about
// 14 by 14 m, worked out here with no network call (docs/event-shop/00-overview.md §4).
// It follows Google's reference encoder (github.com/google/open-location-code,
// js/src/openlocationcode.js, Apache-2.0). Google doesn't publish that encoder
// to npm, and the package under its name is an unmaintained third-party copy.
const ALPHABET = '23456789CFGHJMPQRVWX';
// Integer steps per degree of a full-length code: 20^3 x 5^5 and 20^3 x 4^5.
const LAT_STEPS = 8000 * 3125;
const LNG_STEPS = 8000 * 1024;

export function plusCode(latitude: number, longitude: number) {
  const lngRange = 360 * LNG_STEPS;
  let lat = Math.min(Math.max(Math.floor(latitude * LAT_STEPS) + 90 * LAT_STEPS, 0), 180 * LAT_STEPS - 1);
  let lng = (((Math.floor(longitude * LNG_STEPS) + 180 * LNG_STEPS) % lngRange) + lngRange) % lngRange;
  // Drop the grid digits that only codes longer than 10 use.
  lat = Math.floor(lat / 3125);
  lng = Math.floor(lng / 1024);
  let code = '';
  for (let pair = 0; pair < 5; pair++) {
    code = ALPHABET[lat % 20] + ALPHABET[lng % 20] + code;
    lat = Math.floor(lat / 20);
    lng = Math.floor(lng / 20);
  }
  return `${code.slice(0, 8)}+${code.slice(8)}`;
}
