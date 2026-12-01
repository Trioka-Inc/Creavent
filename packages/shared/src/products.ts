import { z } from 'zod';
import { optionalLongText, text } from './events.js';

// The vendor's product catalog (docs/event-shop/00-overview.md §4,
// 01-data-and-api.md §2.4, §5.1). Limits are 01's proposed values (04 §5 Q9).
export const MAX_PRODUCTS = 100;
export const MAX_PRODUCT_PHOTOS = 4;
export const MAX_PRODUCT_PRICE = 99_999.99;

export const productInputSchema = z.object({
  name: text(80, 'name').min(1, 'Enter the product name'),
  description: optionalLongText(500),
  price: z
    .number('Enter a price')
    // At least a centavo: a smaller amount would round to ₱0.00 in numeric(10,2).
    .min(0.01, 'Enter a price above ₱0')
    .max(MAX_PRODUCT_PRICE, 'Use at most ₱99,999.99')
    // With a tolerance, because 19.99 * 100 is 1998.9999999999998 in floating point.
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most 2 decimals'),
  categoryId: z.uuid('Pick a category'),
  isActive: z.boolean().default(true),
  // In display order: the first is the cover.
  photoFileIds: z
    .array(z.uuid())
    .max(MAX_PRODUCT_PHOTOS, `Add up to ${MAX_PRODUCT_PHOTOS} photos`)
    .refine((ids) => new Set(ids).size === ids.length, 'Each photo can be added once')
    .default([]),
});
export type ProductInput = z.input<typeof productInputSchema>;

export const notOrderableReasonSchema = z.enum(['inactive', 'sold_out', 'category_excluded']);
export type NotOrderableReason = z.infer<typeof notOrderableReasonSchema>;

export const vendorProductSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  price: z.number(),
  currency: z.string(),
  categoryId: z.uuid(),
  categoryName: z.string(),
  isActive: z.boolean(),
  // True while soldOutUntil is still ahead.
  soldOut: z.boolean(),
  soldOutUntil: z.string().nullable(),
  orderable: z.boolean(),
  notOrderableReason: notOrderableReasonSchema.nullable(),
  photos: z.array(z.object({ id: z.uuid(), url: z.string() })),
  sortOrder: z.number().int(),
});
export type VendorProduct = z.infer<typeof vendorProductSchema>;

export const vendorProductsSchema = z.object({
  products: z.array(vendorProductSchema),
  // The vendor's own active categories, the ones a product can use.
  // buyAtBooth: in ORDER_EXCLUDED_CATEGORY_SLUGS ("Food and drinks").
  categories: z.array(z.object({ id: z.uuid(), name: z.string(), buyAtBooth: z.boolean() })),
  // A suspended vendor sees the list but can't change it (02 P2).
  suspended: z.boolean(),
  // "Take orders online" (docs/event-shop/00-overview.md §4): when the vendor turned it on and accepted the Vendor Terms.
  ordersEnabledAt: z.string().nullable(),
});
export type VendorProducts = z.infer<typeof vendorProductsSchema>;

export const soldOutSchema = z.object({ soldOut: z.boolean() });

export const soldOutResponseSchema = z.object({
  product: vendorProductSchema,
  // The vendor's new orders that hold this product, for the warning on the row (02 P2).
  waitingOrderCount: z.number().int(),
});
export type SoldOutResponse = z.infer<typeof soldOutResponseSchema>;

export const productSortSchema = z.object({ productIds: z.array(z.uuid()).max(MAX_PRODUCTS) });

// A listed product on public pages: no internal state, and the sold-out time
// rather than a flag, so a cached page never freezes "sold out".
export const publicProductSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  price: z.number(),
  currency: z.string(),
  categoryName: z.string(),
  photoUrls: z.array(z.string()),
  soldOutUntil: z.string().nullable(),
});
export type PublicProduct = z.infer<typeof publicProductSchema>;
