import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { PlaceSearch } from '@creavent/shared';
import { appConfig } from '../config.js';
import { citiesViewbox } from './address-location.js';

// LocationIQ Autocomplete (https://docs.locationiq.com/reference/autocomplete-api):
// the Philippines, and only places inside the box around the delivery cities'
// barangays (`viewbox` with `bounded=1`), since nothing outside them can be a
// delivery address. The key stays here, never in the browser.
export async function searchPlaces(q = ''): Promise<PlaceSearch> {
  const { locationiqKey, deliveryAreaCities } = appConfig();
  const key = locationiqKey.trim();
  const viewbox = citiesViewbox(deliveryAreaCities);
  const query = q.trim();
  if (!key || !viewbox) return { available: false, results: [] };
  if (query.length < 3) return { available: true, results: [] };
  const url = new URL('https://api.locationiq.com/v1/autocomplete');
  url.search = new URLSearchParams({ key, q: query, countrycodes: 'ph', viewbox, bounded: '1', limit: '5', dedupe: '1' }).toString();
  const res = await fetch(url, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  // LocationIQ answers 404 when it finds nothing.
  if (res?.status === 404) return { available: true, results: [] };
  const places = res?.ok ? ((await res.json().catch(() => null)) as { display_name?: string; lat?: string; lon?: string }[] | null) : null;
  if (!Array.isArray(places)) throw new ServiceUnavailableException("Search isn't working right now");
  const results = places
    .map((p) => ({ label: String(p.display_name ?? ''), latitude: Number(p.lat), longitude: Number(p.lon) }))
    .filter((p) => p.label && Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
  return { available: true, results };
}

// LocationIQ's free plan allows 2 requests a second, 60 a minute and 5,000 a
// day for the whole account (https://locationiq.com/pricing). Counted per
// user: every request reaches the API through the web app, from one address.
// shortcut: the account-wide limits aren't enforced here; past them LocationIQ
// answers 429 and the map says search isn't working. Add a shared limit if many
// people search at once.
export const PLACE_SEARCH_LIMITS = [
  // Over it, a short block (not the rest of the second), and the map tries once more.
  { name: 'second', ttl: 1_000, limit: 2, blockDuration: 500 },
  { name: 'minute', ttl: 60_000, limit: 30 },
  { name: 'day', ttl: 86_400_000, limit: 500 },
];

@Injectable()
export class PerUserThrottler extends ThrottlerGuard {
  protected async getTracker(req: { user: { id: string } }) {
    return req.user.id;
  }
}
