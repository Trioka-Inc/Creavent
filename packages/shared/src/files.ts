import { z } from 'zod';

// Upload rules (spec §11.1). Each feature adds its purposes when it is built.
export const imageMimeTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
// Documents may also be PDFs, only in private purposes (spec §10, §11.1).
export const documentMimeTypes = [...imageMimeTypes, 'application/pdf'] as const;

export const uploadPurposeSchema = z.enum([
  'avatar',
  'vendor_photo',
  'organizer_logo',
  'event_cover',
  'payment_qr',
  'vendor_floor_plan',
  'public_floor_plan',
  'application_document',
  'payment_proof',
  'product_photo',
]);
export type UploadPurpose = z.infer<typeof uploadPurposeSchema>;

const MB = 1024 * 1024;

export const uploadRules: Record<
  UploadPurpose,
  // Private files go to the private bucket and are opened through the API
  // with a short-lived address (spec §11.6).
  // `pdf`: PDFs are accepted too, stored as uploaded and always downloaded.
  { maxBytes: number; minWidth?: number; minHeight?: number; label: string; private?: boolean; pdf?: boolean }
> = {
  avatar: { maxBytes: 5 * MB, minWidth: 256, minHeight: 256, label: 'Avatar' },
  organizer_logo: { maxBytes: 5 * MB, minWidth: 256, minHeight: 256, label: 'Logo' },
  vendor_photo: { maxBytes: 10 * MB, label: 'Photo' },
  event_cover: { maxBytes: 10 * MB, minWidth: 1280, minHeight: 720, label: 'Cover' },
  payment_qr: { maxBytes: 5 * MB, label: 'QR code', private: true },
  vendor_floor_plan: { maxBytes: 10 * MB, label: 'Vendor floor plan' },
  public_floor_plan: { maxBytes: 10 * MB, label: 'Public floor plan' },
  application_document: { maxBytes: 10 * MB, label: 'Document', private: true, pdf: true },
  payment_proof: { maxBytes: 10 * MB, label: 'Proof of payment', private: true },
  product_photo: { maxBytes: 10 * MB, label: 'Product photo' },
};

// Step 1, Ask: what the browser is about to upload.
export const askUploadSchema = z.object({
  purpose: uploadPurposeSchema,
  mimeType: z.enum(documentMimeTypes, 'Use a JPEG, PNG, or WebP photo, or a PDF'),
  sizeBytes: z.number().int().positive(),
});
export type AskUploadInput = z.infer<typeof askUploadSchema>;

export const askUploadResponseSchema = z.object({
  fileId: z.uuid(),
  // A signed address that accepts one PUT of the declared type and size, for
  // 5 minutes.
  uploadUrl: z.string(),
  headers: z.record(z.string(), z.string()),
});
export type AskUploadResponse = z.infer<typeof askUploadResponseSchema>;

export const uploadedFileSchema = z.object({
  id: z.uuid(),
  purpose: uploadPurposeSchema,
  url: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
});
export type UploadedFile = z.infer<typeof uploadedFileSchema>;

// The part of the photo to keep, in the photo's own pixels after it is turned
// upright. Only event covers take one: a 16:9 frame the organizer moves and
// zooms. Without it the cover is cropped from the center (spec §11.5).
export const cropSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type Crop = z.infer<typeof cropSchema>;

// Step 3, Complete.
export const completeUploadSchema = z.object({ crop: cropSchema.optional() });
export type CompleteUploadInput = z.infer<typeof completeUploadSchema>;
