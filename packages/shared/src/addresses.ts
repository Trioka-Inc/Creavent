import { z } from 'zod';
import { optionalLongText, optionalText, text } from './events.js';
import { phoneSchema } from './onboarding.js';

// Delivery addresses with a map pin, and the venue pin (docs/event-shop/00-overview.md §4,
// 01-data-and-api.md §5.3).

// At most this many live addresses per user (proposed, 04 §5 Q9).
export const MAX_ADDRESSES = 10;

// Stored as numeric(9,6): 6 decimals, about 11 cm.
const coordinate = (min: number, max: number) =>
  z
    .number('Put the pin on the map')
    .min(min, `Use a number from ${min} to ${max}`)
    .max(max, `Use a number from ${min} to ${max}`)
    .transform((v) => Math.round(v * 1e6) / 1e6);

export const pinSchema = z.object({ latitude: coordinate(-90, 90), longitude: coordinate(-180, 180) });
export type PinInput = z.input<typeof pinSchema>;

// What the API works out from a pin: never typed, never from the client.
export const addressLocationSchema = z.object({
  barangay: z.string(),
  barangayPsgcCode: z.string(),
  city: z.string(),
  plusCode: z.string(),
});
export type AddressLocation = z.infer<typeof addressLocationSchema>;

// Place search for the map pin, answered by the API (LocationIQ, docs/architecture.md §8.1).
// `available` is false while the API has no LOCATIONIQ_KEY: the map hides its search box.
export const placeSearchQuerySchema = z.object({ q: z.string().max(200).optional() });
export const placeSearchSchema = z.object({
  available: z.boolean(),
  results: z.array(z.object({ label: z.string(), latitude: z.number(), longitude: z.number() })),
});
export type PlaceSearch = z.infer<typeof placeSearchSchema>;

// How the pin was last set: "Use my location", a search result, or moving the map.
export const addressPinSourceSchema = z.enum(['gps', 'search', 'drag']);
export type AddressPinSource = z.infer<typeof addressPinSourceSchema>;

const confirmed = z.literal(true, 'Confirm the pin first');

// The typed fields of the address form.
export const addressFieldsSchema = z.object({
  label: optionalText(30),
  recipientName: text(100, 'name').min(1, 'Enter the name of the person receiving it'),
  phone: phoneSchema,
  addressLine: text(200, 'address').min(1, 'Enter the house, street and building'),
  landmark: text(120, 'landmark').min(1, 'Enter something the rider can look for'),
  notes: optionalLongText(300),
});

export const addressInputSchema = pinSchema
  .extend(addressFieldsSchema.shape)
  .extend({
    pinSource: addressPinSourceSchema,
    // The browser's reported accuracy, rounded up to whole metres. Capped
    // well under the int column's limit: a fix 100 km off is no fix.
    gpsAccuracyM: z
      .number()
      .min(0)
      .max(100_000)
      .nullable()
      .optional()
      .transform((v) => (v == null ? null : Math.ceil(v))),
    // The consumer always confirms or drags the pin (00 §4).
    pinConfirmed: confirmed,
    googlePlaceId: optionalText(300),
  })
  .refine((v) => v.gpsAccuracyM === null || v.pinSource === 'gps', {
    path: ['gpsAccuracyM'],
    message: 'Only a pin from your location has an accuracy',
  });
export type AddressInput = z.input<typeof addressInputSchema>;

export const addressSchema = z.object({
  id: z.uuid(),
  label: z.string().nullable(),
  recipientName: z.string(),
  phone: z.string(),
  addressLine: z.string(),
  landmark: z.string(),
  barangay: z.string(),
  barangayPsgcCode: z.string(),
  city: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  plusCode: z.string(),
  pinSource: addressPinSourceSchema,
  gpsAccuracyM: z.number().int().nullable(),
  pinConfirmedAt: z.string(),
  googlePlaceId: z.string().nullable(),
  notes: z.string().nullable(),
  isDefault: z.boolean(),
});
export type Address = z.infer<typeof addressSchema>;

// The default first, then the newest.
export const addressesSchema = z.object({ addresses: z.array(addressSchema) });

// The venue's pin on the event's Details tab (00 §4): the organizer confirms it too.
export const venuePinSchema = pinSchema.extend({ landmark: optionalText(120), pinConfirmed: confirmed });
export type VenuePinInput = z.input<typeof venuePinSchema>;

// "Barangay Buhangin". PSA already names some "Barangay 1-A".
export function barangayLabel(name: string) {
  return name.startsWith('Barangay ') ? name : `Barangay ${name}`;
}

// The pin as a Google Maps link, for the order snapshots and the staff
// handoff (docs/event-shop/00-overview.md §4, 01-data-and-api.md §9.2).
export function googleMapsUrl(latitude: number, longitude: number) {
  return `https://www.google.com/maps/search/?api=1&query=${latitude}%2C${longitude}`;
}
