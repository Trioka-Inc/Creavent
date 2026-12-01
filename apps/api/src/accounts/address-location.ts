import { readFileSync } from 'node:fs';
import { BadRequestException } from '@nestjs/common';
import { plusCode } from './plus-code.js';

type Point = [number, number];
type Barangay = { name: string; psgc: string; city: string; polygons: Point[][][]; box: [number, number, number, number] };
type Geometry = { type: 'Polygon'; coordinates: Point[][] } | { type: 'MultiPolygon'; coordinates: Point[][][] };
type Feature = { properties: { name: string; psgc: string; city: string }; geometry: Geometry };

// Coordinates in whole microdegrees. The file and stored pins have 6 decimals,
// so the on-line test below is exact integer maths, not floating point.
const micro = (degrees: number) => Math.round(degrees * 1e6);

// The official PSGC barangay boundaries of the delivery cities (apps/api/data/README.md),
// read once at start. The barangay is worked out here, never typed or taken
// from Google, so the stored text is our own data (docs/event-shop/00-overview.md §4).
const barangays: Barangay[] = (
  JSON.parse(readFileSync(new URL('../../data/barangays.geojson', import.meta.url), 'utf8')) as { features: Feature[] }
).features.map(({ properties, geometry }) => {
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((rings) =>
    rings.map((ring) => ring.map(([x, y]): Point => [micro(x), micro(y)])),
  );
  const points = polygons.flat(2);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { ...properties, polygons, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
});

// Ray casting over every ring (even-odd, so a hole is outside). A point on a
// line counts as inside, so a pin on the city edge or between two barangays
// still finds one.
function contains(rings: Point[][], x: number, y: number) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const onLine =
        (x - xi) * (yj - yi) === (y - yi) * (xj - xi) &&
        x >= Math.min(xi, xj) && x <= Math.max(xi, xj) && y >= Math.min(yi, yj) && y <= Math.max(yi, yj);
      if (onLine) return true;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// The box around the barangays of these cities, as min lon, min lat, max lon,
// max lat (LocationIQ's viewbox). Null when none is in the file.
export function citiesViewbox(cities: string[]) {
  const boxes = barangays.filter((b) => cities.includes(b.city)).map((b) => b.box);
  if (!boxes.length) return null;
  const degrees = (n: number) => (n / 1e6).toFixed(6);
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))].map(degrees).join(',');
}

// The barangay holding a pin, or null outside every barangay in the file.
export function barangayAt(latitude: number, longitude: number) {
  const x = micro(longitude);
  const y = micro(latitude);
  const found = barangays.find(
    (b) => x >= b.box[0] && y >= b.box[1] && x <= b.box[2] && y <= b.box[3] && b.polygons.some((rings) => contains(rings, x, y)),
  );
  return found ? { barangay: found.name, barangayPsgcCode: found.psgc, city: found.city } : null;
}

// What the address form and every address save work out from a pin
// (docs/event-shop/01-data-and-api.md §5.3). A pin outside the delivery cities is refused.
export function locatePin({ latitude, longitude }: { latitude: number; longitude: number }, cities: string[]) {
  const found = barangayAt(latitude, longitude);
  if (!found || !cities.includes(found.city)) throw new BadRequestException(`We deliver in ${cities.join(' and ')} only for now`);
  return { ...found, plusCode: plusCode(latitude, longitude) };
}
