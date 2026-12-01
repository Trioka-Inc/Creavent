import { z } from 'zod';
import { publicProductSchema } from './products.js';

// The market's online page (docs/event-shop/01-data-and-api.md §5.2, 02 P3).
// Cached for everyone like the event page, so nothing here depends on the
// viewer or on the time: "sold out" is the sold-out time, compared with now
// in the browser. B4 adds the ordering fields (01 §5.2 `ordering`, `takingOrders`).

// orderableCategory is false for ORDER_EXCLUDED_CATEGORY_SLUGS ("Food and
// drinks"): shown, marked "Buy at the booth" (00 §4).
export const marketProductSchema = publicProductSchema.extend({ orderableCategory: z.boolean() });
export type MarketProduct = z.infer<typeof marketProductSchema>;

export const marketVendorSchema = z.object({
  vendorProfileId: z.uuid(),
  shopName: z.string(),
  slug: z.string(),
  avatarUrl: z.string().nullable(),
  // "A-16", or "A-01, A-02" for several slots.
  slotLabel: z.string(),
  // The categories they were accepted for at this event.
  categories: z.array(z.string()),
  // Listed (active, not deleted) products, in the vendor's order.
  products: z.array(marketProductSchema),
});
export type MarketVendor = z.infer<typeof marketVendorSchema>;

export const publicMarketSchema = z.object({
  eventId: z.uuid(),
  slug: z.string(),
  name: z.string(),
  status: z.enum(['announced', 'completed']),
  // Vendors with a reserved slot whose page is available, in slot order.
  vendors: z.array(marketVendorSchema),
});
export type PublicMarket = z.infer<typeof publicMarketSchema>;

export const publicMarketResponseSchema = z.object({ tags: z.array(z.string()), market: publicMarketSchema });
export type PublicMarketResponse = z.infer<typeof publicMarketResponseSchema>;
