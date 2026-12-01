import sharp from 'sharp';
import { MemoryStorage } from '../test/integration/memory-storage.js';
import { prepareImages, replacesSeedPicture, seedFileId, storeImage } from './seed-images.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('seed images', () => {
  it('gives the same file id every time, so seeding again overwrites instead of piling up', () => {
    expect(seedFileId('cover', 'lanang-holiday-flea')).toBe(seedFileId('cover', 'lanang-holiday-flea'));
    expect(seedFileId('cover', 'lanang-holiday-flea')).not.toBe(seedFileId('cover', 'bajada-christmas-flea'));
    expect(seedFileId('logo', 'organizer@creavent.test')).not.toBe(seedFileId('avatar', 'organizer@creavent.test'));
    expect(seedFileId('cover', 'lanang-holiday-flea')).toMatch(uuid);
  });

  it('gives a product photo its own stable id, apart from the other kinds', () => {
    const product = '0b8f2c3e-1d4a-4c5b-9e6f-7a8b9c0d1e2f';

    expect(seedFileId('product', product)).toBe(seedFileId('product', product));
    expect(seedFileId('product', product)).toMatch(uuid);
    expect(seedFileId('product', product)).not.toBe(seedFileId('avatar', product));
    expect(seedFileId('product', product)).not.toBe(seedFileId('product', '5c1d7e8f-2a3b-4c4d-8e5f-6a7b8c9d0e1f'));
  });

  it('keeps the ids of covers seeded before logos existed', () => {
    expect(seedFileId('cover', 'lanang-holiday-flea')).toBe('dc90a95d-4a02-57b7-ba1b-6ea6b8e0361a');
  });

  it("replaces no picture or the seed's earlier one, never one a person uploaded or a named photo already given", () => {
    const earlier = seedFileId('cover', 'matina-night-flea');
    const named = seedFileId('cover', 'matina-night-flea/night-flea');

    expect(replacesSeedPicture(null, 'cover', 'matina-night-flea')).toBe(true);
    expect(replacesSeedPicture(earlier, 'cover', 'matina-night-flea')).toBe(true);
    expect(replacesSeedPicture(named, 'cover', 'matina-night-flea')).toBe(false);
    expect(replacesSeedPicture('9d2f4c1e-0b7a-4e3d-8c6b-5a4f3e2d1c0b', 'cover', 'matina-night-flea')).toBe(false);
    expect(replacesSeedPicture(earlier, 'avatar', 'matina-night-flea')).toBe(false);
  });

  it('turns every demo photo into a 16:9 WebP cover, even the ones below the upload minimum', async () => {
    const covers = await prepareImages('covers', 'event_cover');

    expect(covers).toHaveLength(22);
    expect(covers.map((c) => c.name)).toEqual(expect.arrayContaining(['01', 'night-flea', 'weekend-bazaar']));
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

  it('makes every product photo a WebP within 800 x 800, named after its file', async () => {
    const photos = await prepareImages('products', 'product_photo');

    expect(photos).toHaveLength(31);
    expect(photos.map((p) => p.name)).toEqual(expect.arrayContaining(['denim-jacket', 'cold-brew', 'snake-plant', 'sun-hat']));
    for (const photo of photos) {
      const meta = await sharp(photo.body).metadata();
      expect(meta.format).toBe('webp');
      expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(800);
    }
  });

  it("crops every booth photo to a square avatar, named after its shop's slug", async () => {
    const shops = await prepareImages('shops', 'avatar');

    expect(shops.map((s) => s.name)).toEqual([
      'habi-mindanao',
      'kalye-kicks',
      'kape-dabaw',
      'lolas-ukay',
      'paper-bayani',
      'tahi-tahi-ph',
      'tanim-plant-co',
      'thrift-kingdom',
      'tiangge-finds',
    ]);
    for (const shop of shops) {
      expect(shop.width).toBe(shop.height);
      expect(shop.width).toBeLessThanOrEqual(256);
    }
  });

  it('stores a picture in the public bucket where the public picture route reads it', async () => {
    const storage = new MemoryStorage();
    const [logo] = await prepareImages('logos', 'organizer_logo');

    const file = await storeImage(storage, 'organizer_logo', seedFileId('logo', 'organizer@creavent.test'), logo);

    expect(file.storageKey).toBe(`organizer_logo/${file.id}.webp`);
    expect(file).toMatchObject({ mimeType: 'image/webp', sizeBytes: logo.body.length, width: logo.width, height: logo.height });
    expect(storage.objects.get(`public/${file.storageKey}`)).toMatchObject({ body: logo.body, contentType: 'image/webp' });
  });
});
