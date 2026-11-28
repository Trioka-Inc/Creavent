import sharp from 'sharp';
import { MemoryStorage } from '../test/integration/memory-storage.js';
import { prepareImages, seedFileId, storeImage } from './seed-images.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('seed images', () => {
  it('gives the same file id every time, so seeding again overwrites instead of piling up', () => {
    expect(seedFileId('cover', 'lanang-holiday-flea')).toBe(seedFileId('cover', 'lanang-holiday-flea'));
    expect(seedFileId('cover', 'lanang-holiday-flea')).not.toBe(seedFileId('cover', 'bajada-christmas-flea'));
    expect(seedFileId('logo', 'organizer@creavent.test')).not.toBe(seedFileId('avatar', 'organizer@creavent.test'));
    expect(seedFileId('cover', 'lanang-holiday-flea')).toMatch(uuid);
  });

  it('keeps the ids of covers seeded before logos existed', () => {
    expect(seedFileId('cover', 'lanang-holiday-flea')).toBe('dc90a95d-4a02-57b7-ba1b-6ea6b8e0361a');
  });

  it('turns every demo photo into a 16:9 WebP cover, even the ones below the upload minimum', async () => {
    const covers = await prepareImages('covers', 'event_cover');

    expect(covers).toHaveLength(15);
    for (const cover of covers) {
      const meta = await sharp(cover.body).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBeLessThanOrEqual(1600);
      expect(Math.abs(meta.width! * 9 - meta.height! * 16)).toBeLessThanOrEqual(16);
      expect({ width: cover.width, height: cover.height }).toEqual({ width: meta.width, height: meta.height });
    }
  });

  it('fits every demo logo inside 512 x 512 as an organizer logo, uncropped', async () => {
    const logos = await prepareImages('logos', 'organizer_logo');

    expect(logos).toHaveLength(13);
    for (const logo of logos) {
      const meta = await sharp(logo.body).metadata();
      expect(meta.format).toBe('webp');
      expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(512);
    }
  });

  it('crops every demo logo to a square, at most 256 x 256, as a vendor avatar', async () => {
    const avatars = await prepareImages('logos', 'avatar');

    expect(avatars).toHaveLength(13);
    for (const avatar of avatars) {
      expect(avatar.width).toBe(avatar.height);
      expect(avatar.width).toBeLessThanOrEqual(256);
    }
  });

  it('stores a picture in the public bucket where the public picture route reads it', async () => {
    const storage = new MemoryStorage();
    const [logo] = await prepareImages('logos', 'organizer_logo');

    const file = await storeImage(storage, 'organizer_logo', seedFileId('logo', 'organizer@creavent.test'), logo);

    expect(file.storageKey).toBe(`organizer_logo/${file.id}.webp`);
    expect(file).toMatchObject({ mimeType: 'image/webp', sizeBytes: logo.body.length, width: logo.width, height: logo.height });
    expect(storage.objects.get(`public/${file.storageKey}`)).toEqual({ body: logo.body, contentType: 'image/webp' });
  });
});
