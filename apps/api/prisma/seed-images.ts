// Demo pictures for the seed, so seeded events, organizers and vendors look
// like real ones. The photos live in prisma/seed-images/<folder> and are stored
// the way an upload is (spec §11.5), minus the upload minimums: some demo
// photos are smaller than the minimum, and pictures are never enlarged.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { UploadPurpose } from '@creavent/shared';
import type { ObjectStorage } from '../src/files/storage.js';
import { processImage, withImageSlot } from '../src/files/process-image.js';

const imageDir = new URL('./seed-images/', import.meta.url);

// `name` is the file name without its extension: a product photo's or a
// shop's slug, so the seed can give each photo to its own owner.
export type SeedImage = { name: string; body: Buffer; width: number; height: number };

// Every photo in the folder, processed for the purpose, in file name order.
export async function prepareImages(folder: 'covers' | 'logos' | 'products' | 'shops', purpose: UploadPurpose): Promise<SeedImage[]> {
  const dir = new URL(`${folder}/`, imageDir);
  const names = (await readdir(dir)).filter((name) => /\.(jpe?g|png|webp)$/i.test(name)).sort();
  return Promise.all(
    names.map((name) =>
      withImageSlot(async () => ({ name: name.replace(/\.\w+$/, ''), ...(await processImage(await readFile(new URL(name, dir)), purpose)) })),
    ),
  );
}

// The same owner always gets the same file id (and so the same object in the
// bucket), so seeding again overwrites instead of piling up pictures. `kind`
// keeps one owner's cover, logo, avatar and product photo apart.
export type SeedFileKind = 'cover' | 'logo' | 'avatar' | 'product';
export function seedFileId(kind: SeedFileKind, owner: string) {
  const hex = createHash('sha1').update(`creavent-seed-${kind}:${owner}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// A named demo photo takes the place of no picture or of the one an earlier
// seed gave the owner, never of one a person uploaded. Its own file id keeps
// it apart from the earlier one, since public pictures are cached for a year.
export function replacesSeedPicture(current: string | null, kind: SeedFileKind, owner: string) {
  return current === null || current === seedFileId(kind, owner);
}

// One file per owner, as the app does: replacing a picture deletes the old
// file, which must not take another owner's picture with it.
export async function storeImage(storage: ObjectStorage, purpose: UploadPurpose, id: string, image: SeedImage) {
  const storageKey = `${purpose}/${id}.webp`;
  await storage.put('public', storageKey, image.body, 'image/webp');
  return { id, storageKey, mimeType: 'image/webp', sizeBytes: image.body.length, width: image.width, height: image.height };
}
