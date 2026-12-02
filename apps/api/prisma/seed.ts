// Seed data for local development and staging only (architecture §5.3), so
// every Phase 1 and Phase 2 screen can be seen without clicking through signup:
//
//   admin@creavent.test      admin
//   vendor@creavent.test     vendor, onboarding finished
//   organizer@creavent.test  organizer, approved
//   pending@, pending2@, rejected@, later@creavent.test
//                            organizers in each other approval state
//
// Events (Phase 2), for organizer@ unless noted. Every seeded event has a demo
// cover, every organizer a logo, and every vendor an avatar, from
// prisma/seed-images, uploaded to R2 (without the R2 settings, the seed makes
// no pictures and says so).
//   Matina Night Flea, January  draft, payment details missing (4 of 5 steps)
//   Lanang Holiday Flea         open to vendors, vendors choose a preferred slot,
//                               up to 2 slots per vendor, A-16 set aside
//   Bajada Christmas Flea       open to vendors, applications closed
//   Mintal Weekend Bazaar       pending@'s ready draft, waiting for approval
//
// Applications (Phase 3), at Lanang Holiday Flea:
//   vendor2@ Tahi-Tahi PH    submitted
//   vendor3@ Thrift Kingdom  withdrawn
//   vendor4@ Paper Bayani    approved, wants 2 slots, prefers A-05 and A-06
//   vendor5@ Tanim Plant Co. declined with a note
//   vendor6@ Habi Mindanao   slots A-01 and A-02, payment waiting
//   vendor7@ Kalye Kicks     slot B-04, reserved (payment approved)
//   vendor8@ Bulak Studio    slot A-03, payment overdue
//   vendor9@ Retro Laruan    removed, can't apply again
//
// Slot price privacy (prototype F1, docs/event-shop/01-data-and-api.md §10):
// Lanang Holiday Flea is approved_vendors, so vendor2@ (submitted), vendor3@
// (withdrawn), vendor5@ (declined) and organizer2@ (who also sells, the rival
// case) see "Price shared after approval", while vendor4@ (approved) sees the
// prices. Matina Night Flea and Tiangge Christmas Bazaar (where waiting vendors
// have preferred slots) are all_vendors. Other new events get the default,
// approved_vendors.
//
// Reports and moderation (Phase 5) are listed in their section at the end.
// Products (prototype B2) are listed in their section at the very end.
//
// Prototype B3a (docs/event-shop/01-data-and-api.md §10):
//   consumer@creavent.test   Rina Villanueva, a shopper with no role, a phone,
//                            and two delivery addresses: Home (default) and Office
//   consumer2@creavent.test  Marco Tan, no phone and no address yet
//   Venue pins on Matina Night Flea, Lanang Holiday Flea and Bajada Christmas
//   Flea. Matina Night Flea, January has none, to show the empty state.
//
// Prototype B3b: Kalachuchi Weekday Market (organizer@), always running from
// today to 6 days from now, with the eight catalogs and Kape Dabaw's food on
// its online page. Listed in its section at the very end.
//
// Prototype B4 (ordering): Kalachuchi Weekday Market runs from today to 6
// days from now, and takes orders every day from 6 AM to 10:30 PM. consumer@
// has an order there in every B4 state (see its section at the end).
//
// Demo seed (prototype B7): sample photos, fictional, in prisma/seed-images.
// Every live product has its photo (products/) but Habi Mindanao's T'nalak
// table runner, the nine shops below use their booth photo as their avatar
// (shops/), and eight events have a named cover (covers/, see coverFor).
// Tahi-Tahi PH, Thrift Kingdom, Tanim Plant Co. and Tiangge Finds have
// catalogs too, and booths K-06 to K-09 at Kalachuchi Weekday Market, where
// all eight non-food shops take orders.
//
// The section "A populated platform" adds 4 more organizers, 3 in other
// states, 23 more vendors, and about 20 more events with their bookings and
// applications. It lists them.
//
// All use SEED_PASSWORD from apps/api/.env. Run with `pnpm db:seed` from the
// repo root. Safe to run again: existing accounts are left as they are.
import { hashPassword } from 'better-auth/crypto';
import { googleMapsUrl, type UploadPurpose } from '@creavent/shared';
import { Prisma, type ApprovalStatus } from '../src/generated/prisma/client.js';
import { barangayAt } from '../src/accounts/address-location.js';
import { plusCode } from '../src/accounts/plus-code.js';
import { appConfig, deliveryFeeConfig } from '../src/config.js';
import { retireFiles } from '../src/files/files.service.js';
import { R2Storage } from '../src/files/storage.js';
import { computeDeliveryFee } from '../src/orders/delivery-fee.js';
import { orderMoney } from '../src/orders/order-money.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { prepareImages, replacesSeedPicture, seedFileId, storeImage, type SeedFileKind, type SeedImage } from './seed-images.js';

// Only a database on this machine, unless ALLOW_SEED=staging says otherwise:
// the seed creates an admin with a known password.
const dbHost = new URL(process.env.DATABASE_URL ?? 'postgresql://x@localhost').hostname;
const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(dbHost);
if (!local && process.env.ALLOW_SEED !== 'staging') {
  throw new Error(`Refusing to seed the database on ${dbHost}. Set ALLOW_SEED=staging to seed staging.`);
}
if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'staging') {
  throw new Error('The seed is for local and staging databases only');
}
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 8) throw new Error('Set SEED_PASSWORD (8+ characters) in apps/api/.env');

// Events, organizers and vendors get demo pictures, which are uploaded to the
// public bucket. Check the settings now, before any row is written.
const missingR2 = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_BUCKET'].filter((name) => !process.env[name]?.trim());
// shortcut: without R2 the seed makes no demo pictures; seeding again with the
// R2 settings gives every event, organizer and vendor its picture.
if (missingR2.length > 0) console.warn(`No demo pictures: set ${missingR2.join(', ')} in apps/api/.env to upload them to R2.`);

const prisma = new PrismaService();
const storage = missingR2.length > 0 ? null : new R2Storage();
// Named covers (B7) for the events they show. The other covers go around.
const coverFor: Record<string, string> = {
  'matina-night-flea': 'night-flea',
  'ukay-sunday-lilom-park': 'ukay-sunday',
  'davao-makers-market-november': 'makers-market',
  'tiangge-christmas-bazaar': 'christmas-bazaar',
  'buhangin-green-market-november': 'green-market',
  'kadayawan-makers-fair': 'kadayawan-fair',
  'digos-rainy-night-market': 'rainy-night-market',
  'kalachuchi-weekday-market': 'weekend-bazaar',
};
const coverPhotos = await prepareImages('covers', 'event_cover');
const covers = coverPhotos.filter((c) => !Object.values(coverFor).includes(c.name));
const logos = await prepareImages('logos', 'organizer_logo');
const avatars = await prepareImages('logos', 'avatar');
const shopPhotos = await prepareImages('shops', 'avatar');
const productPhotos = await prepareImages('products', 'product_photo');
function photo(images: SeedImage[], name: string) {
  const found = images.find((i) => i.name === name);
  if (!found) throw new Error(`No seed photo named ${name}`);
  return found;
}
const hash = await hashPassword(password);
const terms = process.env.TERMS_VERSION ?? '2026-11-12';
const privacy = process.env.PRIVACY_VERSION ?? '2026-11-12';

// Stores a demo picture and its file row, and returns the file's id. Seeding
// again overwrites the same object and keeps the same row.
async function demoFile(kind: SeedFileKind, purpose: UploadPurpose, owner: string, image: SeedImage, uploadedBy: string) {
  if (!storage) return null;
  const file = await storeImage(storage, purpose, seedFileId(kind, owner), image);
  await prisma.file.upsert({ where: { id: file.id }, update: {}, create: { ...file, uploadedBy, purpose, status: 'ready' } });
  return file.id;
}

// Gives an owner a named demo photo (B7) in place of no picture or the seed's
// earlier one, and retires that one as replacing a picture in the app does.
async function swapPicture(
  kind: SeedFileKind,
  purpose: UploadPurpose,
  owner: string,
  image: SeedImage,
  uploadedBy: string,
  current: string | null,
  attach: (fileId: string) => Promise<unknown>,
) {
  if (!replacesSeedPicture(current, kind, owner)) return;
  const fileId = await demoFile(kind, purpose, `${owner}/${image.name}`, image, uploadedBy);
  if (!fileId) return;
  await attach(fileId);
  await retireFiles(prisma, [current], [fileId]);
}

// The demo logos go around in turn, so an account keeps its logo from one seed
// to the next. One that already has a picture keeps it.
let organizersSeeded = 0;
let vendorsSeeded = 0;

async function user(email: string, fullName: string, extra: { isAdmin?: boolean; phone?: string } = {}) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  const created = await prisma.user.create({
    data: { email, fullName, emailVerified: true, ageConfirmedAt: new Date(), ...extra },
  });
  await prisma.account.create({ data: { userId: created.id, providerId: 'credential', accountId: created.id, password: hash } });
  await prisma.legalAcceptance.createMany({
    data: [
      { userId: created.id, document: 'terms', version: terms },
      { userId: created.id, document: 'privacy', version: privacy },
    ],
  });
  return created;
}

async function organizer(
  email: string,
  displayName: string,
  status: ApprovalStatus,
  daysAgo: number,
  extra: { city?: string; about?: string; phone?: string; ownerName?: string } = {},
) {
  const u = await user(email, extra.ownerName ?? `${displayName} Owner`, { phone: extra.phone ?? '+639000000001' });
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@creavent.test' } });
  const slug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const logo = logos[organizersSeeded++ % logos.length];
  const organizerProfile = await prisma.organizerProfile.upsert({
    where: { userId: u.id },
    update: {},
    create: {
      userId: u.id,
      displayName,
      slug,
      city: extra.city ?? 'Davao City',
      about: extra.about ?? 'Monthly community market.',
      socialLinks: [`https://facebook.com/${slug}`],
    },
  });
  if (!organizerProfile.logoFileId) {
    const logoFileId = await demoFile('logo', 'organizer_logo', email, logo, u.id);
    await prisma.organizerProfile.update({ where: { id: organizerProfile.id }, data: { logoFileId } });
  }
  await prisma.userRole.upsert({
    where: { userId_role: { userId: u.id, role: 'organizer' } },
    update: {},
    create: {
      userId: u.id,
      role: 'organizer',
      onboardingStep: 4,
      approvalStatus: status,
      contactEmail: email,
      approvalSubmittedAt: status === 'not_submitted' ? null : new Date(Date.now() - daysAgo * 86_400_000),
      rejectionReason: status === 'rejected' ? 'Add a page that shows your past events' : null,
      // Decided requests carry the review, so the profile marks reviewed links.
      ...(status === 'approved' || status === 'rejected'
        ? { reviewedById: admin.id, reviewedAt: new Date(Date.now() - (daysAgo - 1) * 86_400_000), reviewedLinks: [`https://facebook.com/${slug}`] }
        : {}),
    },
  });
}

// A shop with a booth photo (shops/<slug>) gets it; the others a demo logo.
async function giveAvatar(u: { id: string; email: string; avatarFileId: string | null }, slug?: string) {
  const image = avatars[vendorsSeeded++ % avatars.length];
  const booth = shopPhotos.find((s) => s.name === slug);
  if (booth) {
    await swapPicture('avatar', 'avatar', u.email, booth, u.id, u.avatarFileId, (avatarFileId) => prisma.user.update({ where: { id: u.id }, data: { avatarFileId } }));
    return;
  }
  if (u.avatarFileId) return;
  const avatarFileId = await demoFile('avatar', 'avatar', u.email, image, u.id);
  await prisma.user.update({ where: { id: u.id }, data: { avatarFileId } });
}

await user('admin@creavent.test', 'Ana Admin', { isAdmin: true });

const vendor = await user('vendor@creavent.test', 'Lola Reyes', { phone: '+639000001093' });
await giveAvatar(vendor, 'lolas-ukay');
const preloved = await prisma.category.findUniqueOrThrow({ where: { slug: 'preloved-clothing' } });
const profile = await prisma.vendorProfile.upsert({
  where: { userId: vendor.id },
  update: {},
  create: { userId: vendor.id, shopName: "Lola's Ukay", slug: 'lolas-ukay', description: 'Hand-picked preloved tops and denim.', socialLinks: [] },
});
await prisma.vendorProfileCategory.upsert({
  where: { vendorProfileId_categoryId: { vendorProfileId: profile.id, categoryId: preloved.id } },
  update: {},
  create: { vendorProfileId: profile.id, categoryId: preloved.id },
});
await prisma.userRole.upsert({
  where: { userId_role: { userId: vendor.id, role: 'vendor' } },
  update: {},
  create: { userId: vendor.id, role: 'vendor', onboardingStep: 4 },
});

await organizer('organizer@creavent.test', 'Matina Night Flea', 'approved', 10);
await organizer('pending@creavent.test', 'Bazaar ng Mintal', 'pending_review', 3);
await organizer('pending2@creavent.test', 'Lanang Holiday Flea', 'pending_review', 1);
await organizer('rejected@creavent.test', 'Bajada Ukay', 'rejected', 5);
await organizer('later@creavent.test', 'Toril Sunday Market', 'not_submitted', 0);

// Manila time, as the organizer enters it.
const at = (date: string, time: string) => new Date(`${date}T${time}:00+08:00`);

// The demo photos go around in order, so an event keeps its photo from one
// seed to the next.
let eventsSeeded = 0;

async function event(
  email: string,
  slug: string,
  data: Omit<Prisma.EventUncheckedCreateInput, 'organizerProfileId' | 'eventTypeId' | 'slug'>,
  typeSlug = 'flea-market',
) {
  const rotated = covers[eventsSeeded++ % covers.length];
  const named = coverFor[slug] ? photo(coverPhotos, coverFor[slug]) : undefined;
  const existing = await prisma.event.findUnique({ where: { slug }, select: { id: true, coverFileId: true } });
  if (existing?.coverFileId && !named) return;
  const owner = await prisma.organizerProfile.findFirstOrThrow({ where: { user: { email } } });
  if (existing && named) {
    await swapPicture('cover', 'event_cover', slug, named, owner.userId, existing.coverFileId, (coverFileId) => prisma.event.update({ where: { id: existing.id }, data: { coverFileId } }));
    return;
  }
  const coverFileId = await demoFile('cover', 'event_cover', named ? `${slug}/${named.name}` : slug, named ?? rotated, owner.userId);
  // An event from an earlier seed, made before covers, only gets its photo.
  if (existing) {
    await prisma.event.update({ where: { id: existing.id }, data: { coverFileId } });
    return;
  }
  const type = await prisma.eventType.findUniqueOrThrow({ where: { slug: typeSlug } });
  await prisma.event.create({ data: { ...data, slug, coverFileId, organizerProfileId: owner.id, eventTypeId: type.id } });
}

const category = async (slug: string) => (await prisma.category.findUniqueOrThrow({ where: { slug } })).id;
const [vintage, crafts, food, plants] = await Promise.all(['vintage', 'handmade-and-crafts', 'food-and-drinks', 'plants'].map(category));
const policy = [
  'Pay your slot fee within 24 hours of being assigned a slot. Unpaid slots may be given to another vendor.',
  'If you withdraw 7 or more days before the event, we refund 50% of your fee. Within 7 days, fees are not refundable.',
  'If we cancel the event, you get a full refund within 5 days.',
].join('\n\n');
const row = (prefix: string, count: number, section: string, sizeLabel: string, start: number, price?: number) =>
  Array.from({ length: count }, (_, i) => ({
    label: `${prefix}-${String(i + 1).padStart(2, '0')}`,
    section,
    sizeLabel,
    price: price ?? null,
    sortOrder: start + i,
  }));
const venue = (venueName: string, addressLine: string, city = 'Davao City', province?: string) => ({
  venueName,
  addressLine,
  city,
  ...(province ? { province } : {}),
});
const contact = 'Joanna Lim · 0900 000 7720 · text for questions';

await event('organizer@creavent.test', 'matina-night-flea-january', {
  name: 'Matina Night Flea, January',
  description: 'Our monthly night market at Sampaguita Event Grounds: ukay-ukay, vintage denim, local crafts, plants and street food from sundown until 11.',
  startsAt: at('2027-01-16', '17:00'),
  endsAt: at('2027-01-16', '23:00'),
  ...venue('Sampaguita Event Grounds', 'MacArthur Highway, Matina'),
  vendorContactInfo: contact,
  applicationsCloseAt: at('2027-01-07', '23:59'),
  ingressInfo: 'From 3 PM, Gate 2',
  policyText: policy,
  defaultSlotPrice: 800,
  categories: { create: [{ categoryId: preloved.id, maxVendors: 12 }, { categoryId: vintage, maxVendors: 6 }, { categoryId: food, maxVendors: 6 }] },
  documents: { create: [{ name: 'Barangay business clearance', sortOrder: 0 }, { name: 'Sanitary permit', categoryId: food, sortOrder: 1 }] },
  slots: { create: [...row('A', 16, 'Main walkway', '2 × 2 m', 0), ...row('B', 12, 'Entrance', '3 × 3 m', 16, 1500)] },
});

await event('organizer@creavent.test', 'lanang-holiday-flea', {
  name: 'Lanang Holiday Flea',
  description: 'Three nights of preloved finds, crafts and food before Christmas.',
  startsAt: at('2026-12-18', '15:00'),
  endsAt: at('2026-12-20', '23:00'),
  ...venue('Lantaw Covered Court', 'Lanang'),
  vendorContactInfo: contact,
  applicationsCloseAt: at('2026-12-10', '23:59'),
  policyText: policy,
  status: 'open_to_vendors',
  openedToVendorsAt: new Date(),
  applicationsOpen: true,
  slotMode: 'vendor_preference',
  maxSlotsPerVendor: 2,
  defaultSlotPrice: 800,
  // Explicit, so the demo keeps both settings if the default changes (CR-11).
  slotPriceVisibility: 'approved_vendors',
  categories: {
    create: [
      { categoryId: preloved.id, maxVendors: 12 },
      { categoryId: crafts, maxVendors: 8 },
      { categoryId: vintage, maxVendors: 6 },
      { categoryId: food, maxVendors: 6 },
      { categoryId: plants, maxVendors: 4 },
    ],
  },
  documents: { create: [{ name: 'Barangay business clearance', sortOrder: 0 }, { name: 'Sanitary permit', categoryId: food, sortOrder: 1 }] },
  paymentMethods: {
    create: [
      { channel: 'gcash', label: 'GCash, Joanna L.', accountName: 'Joanna L.', accountNumber: '0900 000 7720', sortOrder: 0 },
      { channel: 'bank', label: 'Bank transfer, Joanna Lim', accountName: 'Joanna Lim', accountNumber: '1234 5678 90', notes: 'BPI savings', sortOrder: 1 },
    ],
  },
  slots: {
    create: [
      ...row('A', 16, 'Main walkway', '2 × 2 m', 0).map((s) => (s.label === 'A-16' ? { ...s, setAsideAt: new Date(), setAsideNote: 'Organizer booth' } : s)),
      ...row('B', 12, 'Entrance', '3 × 3 m', 16, 1500),
      ...row('F', 6, 'Food row', '3 × 3 m', 28, 1200).map((s) => ({ ...s, note: 'With power' })),
    ],
  },
});

await event('organizer@creavent.test', 'bajada-christmas-flea', {
  name: 'Bajada Christmas Flea',
  description: 'A one-night Christmas market at the covered court.',
  startsAt: at('2026-12-12', '16:00'),
  endsAt: at('2026-12-12', '22:00'),
  ...venue('Banaba Covered Court', 'J.P. Laurel Avenue, Bajada'),
  vendorContactInfo: contact,
  policyText: policy,
  status: 'open_to_vendors',
  openedToVendorsAt: new Date(),
  applicationsOpen: false,
  defaultSlotPrice: 600,
  categories: { create: [{ categoryId: preloved.id, maxVendors: 10 }, { categoryId: crafts, maxVendors: null }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Joanna L.', accountName: 'Joanna L.', accountNumber: '0900 000 7720', sortOrder: 0 }] },
  slots: { create: row('C', 20, 'Covered court', '2 × 2 m', 0) },
});

await event('pending@creavent.test', 'mintal-weekend-bazaar', {
  name: 'Mintal Weekend Bazaar',
  description: 'Two days of bazaar stalls in Mintal.',
  startsAt: at('2027-02-06', '09:00'),
  endsAt: at('2027-02-07', '18:00'),
  ...venue('Kamunggay Market Grounds', 'Mintal, Tugbok'),
  vendorContactInfo: 'Text 0900 000 1111',
  policyText: policy,
  defaultSlotPrice: 500,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }] },
  paymentMethods: { create: [{ channel: 'maya', label: 'Maya, Bazaar ng Mintal', accountName: 'Bazaar ng Mintal', accountNumber: '0900 000 1111', sortOrder: 0 }] },
  slots: { create: row('M', 10, 'Grounds', '2 × 2 m', 0) },
});

// Phase 3: more vendors, and applications to Lanang Holiday Flea in each
// state. vendor@ has none there, so the Apply page can be tried by hand.
// Seeded applications have no document files.
async function seedVendor(
  email: string,
  fullName: string,
  shopName: string,
  slug: string,
  categoryIds: string[],
  extra: { description?: string; products?: string; city?: string; phone?: string; socialLinks?: string[] } = {},
) {
  const { phone = '+639000000002', ...details } = extra;
  const u = await user(email, fullName, { phone });
  await giveAvatar(u, slug);
  const p = await prisma.vendorProfile.upsert({
    where: { userId: u.id },
    update: {},
    create: { userId: u.id, shopName, slug, socialLinks: [], ...details, categories: { create: categoryIds.map((categoryId) => ({ categoryId })) } },
  });
  await prisma.userRole.upsert({
    where: { userId_role: { userId: u.id, role: 'vendor' } },
    update: {},
    create: { userId: u.id, role: 'vendor', onboardingStep: 4 },
  });
  return p;
}

async function application(
  vendorProfileId: string,
  eventSlug: string,
  categoryId: string,
  data: Partial<Prisma.ApplicationUncheckedCreateInput> & { preferredLabels?: string[]; daysAgo?: number } = {},
) {
  const target = await prisma.event.findUniqueOrThrow({ where: { slug: eventSlug } });
  if (await prisma.application.findFirst({ where: { eventId: target.id, vendorProfileId } })) return null;
  const { preferredLabels = [], daysAgo = 1, ...rest } = data;
  const preferred = await prisma.slot.findMany({ where: { eventId: target.id, label: { in: preferredLabels } } });
  const submittedAt = new Date(Date.now() - daysAgo * 86_400_000);
  return prisma.application.create({
    data: {
      eventId: target.id,
      vendorProfileId,
      preferredSlots: { create: preferred.map((x) => ({ slotId: x.id })) },
      policyTextSnapshot: target.policyText ?? '',
      policyAcceptedAt: submittedAt,
      submittedAt,
      categories: { create: [{ categoryId }] },
      ...rest,
    },
  });
}

const tahi = await seedVendor('vendor2@creavent.test', 'Carla Dizon', 'Tahi-Tahi PH', 'tahi-tahi-ph', [crafts]);
const thrift = await seedVendor('vendor3@creavent.test', 'Ben Uy', 'Thrift Kingdom', 'thrift-kingdom', [preloved.id, vintage]);
// No preference while waiting: Lanang's prices are for approved vendors.
await application(tahi.id, 'lanang-holiday-flea', crafts, { vendorNote: 'Near the entrance if possible.', daysAgo: 3 });
await application(thrift.id, 'lanang-holiday-flea', vintage, { status: 'withdrawn', withdrawnAt: new Date(), daysAgo: 4 });
const organizerUser = await prisma.user.findUniqueOrThrow({ where: { email: 'organizer@creavent.test' } });
const decided = { decidedById: organizerUser.id, decidedAt: new Date() };
const paper = await seedVendor('vendor4@creavent.test', 'Mia Santos', 'Paper Bayani', 'paper-bayani', [crafts]);
const tanim = await seedVendor('vendor5@creavent.test', 'Rafa Lim', 'Tanim Plant Co.', 'tanim-plant-co', [plants]);
await application(paper.id, 'lanang-holiday-flea', crafts, { status: 'approved', slotsRequested: 2, preferredLabels: ['A-05', 'A-06'], daysAgo: 6, ...decided });
await application(tanim.id, 'lanang-holiday-flea', plants, { status: 'declined', decisionNote: 'We have enough plant stalls this time.', daysAgo: 5, ...decided });

// An approved vendor with a slot, the payment in a given state. The ended
// states match what the app writes: released (the vendor let go of an unpaid
// slot), removed (the organizer removed the vendor), canceled (the event was
// canceled after the vendor paid). Their payments are archived. Pass
// assignedDaysAgo for an event in the past, so the dates line up.
type AssignmentState = 'waiting' | 'overdue' | 'reserved' | 'released' | 'removed' | 'canceled';
async function seedAssignment(
  vendorProfileId: string,
  categoryId: string,
  labels: string[],
  state: AssignmentState,
  eventSlug = 'lanang-holiday-flea',
  assignedDaysAgo?: number,
) {
  const hour = 3_600_000;
  const target = await prisma.event.findUniqueOrThrow({ where: { slug: eventSlug }, include: { organizerProfile: true } });
  const ownerId = target.organizerProfile!.userId;
  const ended = state === 'released' || state === 'removed' || state === 'canceled';
  const paid = state === 'reserved' || state === 'canceled';
  const assignedAt = new Date(Date.now() - (assignedDaysAgo ?? 2) * 24 * hour);
  const app = await application(vendorProfileId, eventSlug, categoryId, {
    status: state === 'removed' ? 'removed' : 'approved',
    slotsRequested: labels.length,
    daysAgo: assignedDaysAgo === undefined ? 8 : assignedDaysAgo + 2,
    decidedById: ownerId,
    decidedAt: assignedDaysAgo === undefined ? new Date() : new Date(assignedAt.getTime() - 3 * hour),
    ...(state === 'removed'
      ? { removedAt: new Date(assignedAt.getTime() + 30 * hour), removedById: ownerId, removalNote: 'No payment by the deadline', canReapply: true }
      : {}),
  });
  if (!app) return;
  const slots = await prisma.slot.findMany({ where: { eventId: app.eventId, label: { in: labels } } });
  const ev = await prisma.event.findUniqueOrThrow({ where: { id: app.eventId }, include: { paymentMethods: true } });
  const prices = slots.map((x) => Number(x.price ?? ev.defaultSlotPrice ?? 0));
  const price = prices.reduce((sum, p) => sum + p, 0);
  const hours = state === 'overdue' ? -6 : 20;
  const vendorUser = await prisma.vendorProfile.findUniqueOrThrow({ where: { id: vendorProfileId } });
  const reservedAt = paid ? (assignedDaysAgo === undefined ? new Date() : new Date(assignedAt.getTime() + 5 * hour)) : null;
  const endedAt = ended ? new Date(assignedAt.getTime() + 30 * hour) : null;
  await prisma.slotAssignment.create({
    data: {
      slots: { create: slots.map((x, n) => ({ slotId: x.id, priceLocked: prices[n], active: !ended })) },
      eventId: app.eventId,
      applicationId: app.id,
      vendorProfileId,
      status: state === 'waiting' || state === 'overdue' ? 'assigned' : state,
      priceLocked: price,
      paymentInstructionsSnapshot: ev.paymentMethods.map((m) => ({
        id: m.id, channel: m.channel, label: m.label, accountName: m.accountName, accountNumber: m.accountNumber, qrFileId: m.qrFileId, notes: m.notes,
      })),
      assignedAt,
      assignedById: ownerId,
      deadlineAt: assignedDaysAgo === undefined ? new Date(Date.now() + hours * hour) : new Date(assignedAt.getTime() + 24 * hour),
      reservedAt,
      ...(ended
        ? {
            endedAt,
            endedById: state === 'released' ? vendorUser.userId : ownerId,
            endedReason: { released: 'Released by the vendor', removed: 'No payment by the deadline', canceled: 'Event canceled' }[state],
          }
        : {}),
      payment: {
        create: {
          eventId: app.eventId,
          payerUserId: vendorUser.userId,
          payeeUserId: ownerId,
          amountDue: price,
          status: paid ? 'approved' : 'pending',
          ...(paid ? { decidedById: ownerId, decidedAt: reservedAt, amountPaid: price } : {}),
          ...(ended ? { archivedAt: endedAt } : {}),
        },
      },
    },
  });
}
const habi = await seedVendor('vendor6@creavent.test', 'June Abad', 'Habi Mindanao', 'habi-mindanao', [crafts]);
const kalye = await seedVendor('vendor7@creavent.test', 'Paolo Cruz', 'Kalye Kicks', 'kalye-kicks', [preloved.id]);
const bulak = await seedVendor('vendor8@creavent.test', 'Nina Go', 'Bulak Studio', 'bulak-studio', [crafts]);
await seedAssignment(habi.id, crafts, ['A-01', 'A-02'], 'waiting');
await seedAssignment(bulak.id, crafts, ['A-03'], 'overdue');
await seedAssignment(kalye.id, preloved.id, ['B-04'], 'reserved');
const retro = await seedVendor('vendor9@creavent.test', 'Lito Ramos', 'Retro Laruan', 'retro-laruan', [crafts]);
await application(retro.id, 'lanang-holiday-flea', crafts, {
  status: 'removed',
  removedAt: new Date(),
  removedById: organizerUser.id,
  removalNote: 'No payment by the deadline',
  canReapply: false,
  daysAgo: 9,
  ...decided,
});

// Phase 4: public discovery. Dates count from today, so the listing always
// has events this weekend, next weekend, and later.
//   Matina Night Flea         organizer@, announced, this Saturday, 4 vendors
//                             confirmed and 1 still unpaid
//   Ukay Sunday sa Lilom Park organizer2@ (Tiangge Davao), announced, Sunday
//   Pasalubong and Handmade Fair  organizer2@, announced bazaar, Fri to Sun next week
//   Plantita Pop-up           organizer2@, announced pop-up, in 3 weeks
//   Matina Night Flea, October  organizer@, completed, where Lola's Ukay sold
//   Toril Night Market        organizer@, canceled before it was announced
//   Kadayawan Rain Market     organizer2@, canceled after it was announced
const day = 86_400_000;
const manilaToday = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const weekday = new Date(`${manilaToday}T00:00:00Z`).getUTCDay();
const fromToday = (days: number) => new Date(Date.parse(`${manilaToday}T00:00:00Z`) + days * day).toISOString().slice(0, 10);
const saturday = (weeks = 0) => fromToday(((6 - weekday + 7) % 7) + weeks * 7);
const plus = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * day).toISOString().slice(0, 10);
const announced = { status: 'announced' as const, openedToVendorsAt: new Date(Date.now() - 20 * day), announcedAt: new Date(Date.now() - 5 * day), applicationsOpen: false };
const gcash = { create: [{ channel: 'gcash' as const, label: 'GCash, Joanna L.', accountName: 'Joanna L.', accountNumber: '0900 000 7720', sortOrder: 0 }] };

await organizer('organizer2@creavent.test', 'Tiangge Davao', 'approved', 40);

await event('organizer@creavent.test', 'matina-night-flea', {
  name: 'Matina Night Flea',
  description: "Davao's after-work flea market is back at Sampaguita Event Grounds. Stalls of ukay-ukay, vintage denim, local crafts, plants and street food, from sundown until 11.\n\nBring an eco bag and small bills. Most vendors also take GCash.",
  startsAt: at(saturday(), '17:00'),
  endsAt: at(saturday(), '23:00'),
  ...venue('Sampaguita Event Grounds', 'MacArthur Highway, Matina'),
  vendorContactInfo: contact,
  policyText: policy,
  ...announced,
  defaultSlotPrice: 800,
  slotPriceVisibility: 'all_vendors',
  categories: { create: [{ categoryId: preloved.id, maxVendors: 12 }, { categoryId: crafts, maxVendors: 8 }, { categoryId: vintage, maxVendors: 6 }] },
  paymentMethods: gcash,
  slots: { create: [...row('A', 10, 'Main walkway', '2 × 2 m', 0), ...row('B', 6, 'Entrance', '3 × 3 m', 10, 1500)] },
});
await seedAssignment(profile.id, preloved.id, ['A-03'], 'reserved', 'matina-night-flea');
await seedAssignment(kalye.id, preloved.id, ['A-05'], 'reserved', 'matina-night-flea');
await seedAssignment(habi.id, crafts, ['B-01', 'B-02'], 'reserved', 'matina-night-flea');
await seedAssignment(paper.id, crafts, ['B-04'], 'reserved', 'matina-night-flea');
await seedAssignment(bulak.id, crafts, ['A-07'], 'waiting', 'matina-night-flea');

await event('organizer2@creavent.test', 'ukay-sunday-lilom-park', {
  name: 'Ukay Sunday sa Lilom Park',
  description: 'Sunday morning ukay-ukay under the trees at Lilom Park.',
  startsAt: at(plus(saturday(), 1), '07:00'),
  endsAt: at(plus(saturday(), 1), '13:00'),
  ...venue('Lilom Park', 'Palma Gil Street, Poblacion'),
  vendorContactInfo: 'Text 0900 000 0142',
  policyText: policy,
  ...announced,
  defaultSlotPrice: 500,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }] },
  paymentMethods: gcash,
  slots: { create: row('P', 12, 'Park lane', '2 × 2 m', 0) },
});
await seedAssignment(thrift.id, preloved.id, ['P-02'], 'reserved', 'ukay-sunday-lilom-park');

await event(
  'organizer2@creavent.test',
  'pasalubong-and-handmade-fair',
  {
    name: 'Pasalubong and Handmade Fair',
    description: 'Three days of pasalubong, woven goods and handmade gifts from Mindanao makers.',
    startsAt: at(plus(saturday(1), -1), '09:00'),
    endsAt: at(plus(saturday(1), 1), '17:00'),
    ...venue('Tagpo Fair Grounds', 'San Pedro Street, Poblacion'),
    vendorContactInfo: 'Text 0900 000 0142',
    policyText: policy,
    ...announced,
    defaultSlotPrice: 1200,
    categories: { create: [{ categoryId: crafts, maxVendors: null }, { categoryId: food, maxVendors: 8 }] },
    paymentMethods: gcash,
    slots: { create: row('C', 20, 'Fair grounds', '3 × 3 m', 0) },
  },
  'bazaar',
);
await seedAssignment(tahi.id, crafts, ['C-07'], 'reserved', 'pasalubong-and-handmade-fair');

await event(
  'organizer2@creavent.test',
  'plantita-pop-up',
  {
    name: 'Plantita Pop-up',
    description: 'Succulents, herbs and clay pots for one day at Kalachuchi Arcade.',
    startsAt: at(saturday(3), '10:00'),
    endsAt: at(saturday(3), '20:00'),
    ...venue('Kalachuchi Arcade', 'J.P. Laurel Avenue, Bajada'),
    vendorContactInfo: 'Text 0900 000 0142',
    policyText: policy,
    ...announced,
    defaultSlotPrice: 700,
    categories: { create: [{ categoryId: plants, maxVendors: null }] },
    paymentMethods: gcash,
    slots: { create: row('G', 8, 'Garden court', '2 × 2 m', 0) },
  },
  // Pop-up is a vendor-only type now (decided 2026-11-17, U20).
  'bazaar',
);

await event('organizer@creavent.test', 'matina-night-flea-october', {
  name: 'Matina Night Flea, October',
  description: 'Our October night market.',
  startsAt: at('2026-10-17', '17:00'),
  endsAt: at('2026-10-17', '23:00'),
  ...venue('Sampaguita Event Grounds', 'MacArthur Highway, Matina'),
  vendorContactInfo: contact,
  policyText: policy,
  ...announced,
  status: 'completed',
  completedAt: new Date('2026-10-17T16:00:00Z'),
  defaultSlotPrice: 800,
  categories: { create: [{ categoryId: preloved.id, maxVendors: 12 }] },
  paymentMethods: gcash,
  slots: { create: row('A', 10, 'Main walkway', '2 × 2 m', 0) },
});
await seedAssignment(profile.id, preloved.id, ['A-03'], 'reserved', 'matina-night-flea-october');

await event('organizer@creavent.test', 'toril-night-market', {
  name: 'Toril Night Market',
  description: 'A Friday night market in Toril.',
  startsAt: at(plus(saturday(2), -1), '17:00'),
  endsAt: at(plus(saturday(2), -1), '23:00'),
  ...venue('Tambis Market Hall', 'Saavedra Street, Toril'),
  vendorContactInfo: contact,
  policyText: policy,
  status: 'canceled',
  openedToVendorsAt: new Date(Date.now() - 10 * day),
  canceledAt: new Date(Date.now() - day),
  cancelReason: 'The venue is under repair that week.',
  defaultSlotPrice: 600,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }] },
  paymentMethods: gcash,
  slots: { create: row('T', 10, 'Market lane', '2 × 2 m', 0) },
});

await event('organizer2@creavent.test', 'kadayawan-rain-market', {
  name: 'Kadayawan Rain Market',
  description: 'An evening market at the covered court.',
  startsAt: at(saturday(2), '16:00'),
  endsAt: at(saturday(2), '22:00'),
  ...venue('Banaba Covered Court', 'J.P. Laurel Avenue, Bajada'),
  vendorContactInfo: 'Text 0900 000 0142',
  policyText: policy,
  ...announced,
  status: 'canceled',
  canceledAt: new Date(Date.now() - day),
  cancelReason: 'Typhoon signal 2 is expected over Davao that weekend.',
  defaultSlotPrice: 600,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }] },
  paymentMethods: gcash,
  slots: { create: row('K', 10, 'Court', '2 × 2 m', 0) },
});

// ─── A populated platform ────────────────────────────────────────────────────
// More organizers, vendors and events, so lists, filters, dashboards and the
// public pages have something to show. Dates count from today, like Phase 4.
//
// Organizers (approved unless noted), each with their own city and payment:
//   organizer3@ Davao Makers Collective   organizer4@ Digos Night Bazaar
//   organizer5@ Tagum Weekend Market      organizer6@ Buhangin Green Market
//   pending3@ Panabo Craft Circle, pending4@ Catalunan Flea Crew  waiting for review
//   rejected2@ Quick Cash Sale            rejected
//   suspended@ Baratilyo Markets          approved, then suspended by the admin
// Vendors: vendor10@ to vendor31@ (22 shops across every category), and
//   vendor32@ Replika Outlet, suspended.
// Events by status: completed (7 in the past, up to 12 weeks back), announced
// (4 in the next 3 weeks, partly filled), open to vendors (5, with applications
// in each state), draft (3), canceled after announcing (with refunds due) and one
// hidden by the admin. Seeded payments are pending or approved, never "submitted":
// a submitted payment needs a proof image, and seeded rows have no files.
const bios: Record<string, { description: string; products: string; city: string }> = {
  'tahi-tahi-ph': { description: 'Hand-embroidered totes, hoop art and crochet, stitched in Davao.', products: 'Embroidered totes, hoop art, crochet purses', city: 'Davao City' },
  'thrift-kingdom': { description: 'Vintage cameras, records and 90s streetwear, tested and sorted.', products: 'Film cameras, vinyl records, jackets', city: 'Davao City' },
  'paper-bayani': { description: 'Planners, journals and cards made from recycled paper.', products: 'Journals, greeting cards, stickers', city: 'Davao City' },
  'tanim-plant-co': { description: 'Succulents, herbs and air plants in hand-painted pots.', products: 'Succulents, herbs, pots', city: 'Davao City' },
  'habi-mindanao': { description: 'Woven bags and runners from T\'boli and Mandaya weavers.', products: 'Woven bags, table runners, accessories', city: 'Davao City' },
  'kalye-kicks': { description: 'Authentic preloved sneakers, cleaned and sized.', products: 'Sneakers, caps', city: 'Davao City' },
  'bulak-studio': { description: 'Dried flower arrangements and pressed-flower frames.', products: 'Dried flowers, frames, bouquets', city: 'Davao City' },
  'retro-laruan': { description: 'Collectible toys and retro games.', products: 'Die-cast cars, toys', city: 'Davao City' },
  'lolas-ukay': { description: 'Hand-picked preloved tops and denim.', products: 'Tops, denim, dresses', city: 'Davao City' },
};
// The two bios an earlier seed wrote are replaced to match the shops' catalogs (B7).
const earlierBios = ['Screen-printed tote bags and tees with Bisaya wordplay.', 'Branded thrift and 90s streetwear, sorted by size.'];
for (const [slug, bio] of Object.entries(bios)) {
  await prisma.vendorProfile.updateMany({ where: { slug, OR: [{ description: null }, { description: { in: earlierBios } }] }, data: bio });
}
const [books, other] = await Promise.all(['books-and-toys', 'other'].map(category));
const fb = (slug: string) => [`https://facebook.com/${slug}`];
const ig = (slug: string) => [`https://facebook.com/${slug}`, `https://instagram.com/${slug}`];

await organizer('organizer3@creavent.test', 'Davao Makers Collective', 'approved', 75, {
  about: 'A collective of Davao makers running curated craft markets since 2023.',
  ownerName: 'Bea Cortes',
  phone: '+639000000101',
});
await organizer('organizer4@creavent.test', 'Digos Night Bazaar', 'approved', 60, {
  city: 'Digos City',
  about: 'Friday and Saturday night bazaars at Bitoon Plaza, with live acoustic sets.',
  ownerName: 'Randy Monteza',
  phone: '+639000000102',
});
await organizer('organizer5@creavent.test', 'Tagum Weekend Market', 'approved', 50, {
  city: 'Tagum City',
  about: 'Weekend market for Davao del Norte makers and farmers.',
  ownerName: 'Cheche Valdez',
  phone: '+639000000103',
});
await organizer('organizer6@creavent.test', 'Buhangin Green Market', 'approved', 45, {
  about: 'Plants, zero-waste goods and slow food, every other Sunday in Buhangin.',
  ownerName: 'Ian Pelayo',
  phone: '+639000000104',
});
await organizer('pending3@creavent.test', 'Panabo Craft Circle', 'pending_review', 2, { city: 'Panabo City', about: 'Craft nights for Panabo makers.', ownerName: 'Tina Gonzaga' });
await organizer('pending4@creavent.test', 'Catalunan Flea Crew', 'pending_review', 6, { about: 'Neighborhood flea market, new this year.', ownerName: 'Ronnel Abad' });
await organizer('rejected2@creavent.test', 'Quick Cash Sale', 'rejected', 8, { about: 'Big sale events.', ownerName: 'Anon Seller' });
// Was "Baratilyo Pop-ups": Pop-up is a vendor's own event now (U20).
await organizer('suspended@creavent.test', 'Baratilyo Markets', 'approved', 70, { about: 'Bazaars around Davao.', ownerName: 'Eli Navales' });
const adminUser = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@creavent.test' } });
await prisma.userRole.updateMany({
  where: { user: { email: 'suspended@creavent.test' }, role: 'organizer', suspendedAt: null },
  data: { suspendedAt: new Date(Date.now() - 4 * day), suspendedById: adminUser.id, suspensionReason: 'Reports of an event that listed goods the organizer does not sell' },
});

const shops: Array<[string, string, string, string, string[], { description: string; products: string; city: string }]> = [
  ['sulyap', 'Grace Tan', 'Sulyap Vintage', 'sulyap-vintage', [vintage], { description: 'Vintage cameras, vinyl sleeves and 70s-80s homeware.', products: 'Film cameras, homeware, posters', city: 'Davao City' }],
  ['kape', 'Jomar Villanueva', 'Kape Kalinaw', 'kape-kalinaw', [food], { description: 'Single-origin Mindanao coffee, brewed on the spot.', products: 'Hot and iced coffee, beans', city: 'Davao City' }],
  ['puto', 'Maricel Ocampo', 'Puto Maya ni Nanay', 'puto-maya-ni-nanay', [food], { description: 'Puto maya with sikwate and fresh mango, made before sunrise.', products: 'Puto maya, sikwate, bibingka', city: 'Davao City' }],
  ['durian', 'Dindo Pacaña', 'Durian Delights', 'durian-delights', [food], { description: 'Durian candy, ice cream and pastillas from Calinan farms.', products: 'Durian candy, ice cream, pastillas', city: 'Davao City' }],
  ['cactus', 'Andrea Flores', 'Cactus Corner', 'cactus-corner', [plants], { description: 'Cacti and succulents grown in Marilog.', products: 'Cacti, succulents, terrariums', city: 'Davao City' }],
  ['pages', 'Kiko Mendoza', 'Pinoy Pages', 'pinoy-pages', [books], { description: 'Secondhand novels, komiks and textbooks, priced per pile.', products: 'Novels, komiks, textbooks', city: 'Davao City' }],
  ['laruan', 'Trisha Lacson', 'Laruan ni Lolo', 'laruan-ni-lolo', [books, crafts], { description: 'Wooden toys and puzzles carved in Calinan.', products: 'Wooden toys, puzzles, pull cars', city: 'Davao City' }],
  ['hablon', 'Sheena Magno', 'Hablon House', 'hablon-house', [crafts], { description: 'Hand-woven hablon scarves, pouches and bags.', products: 'Scarves, pouches, bags', city: 'Tagum City' }],
  ['bakal', 'Rey Balbuena', 'Bakal Bayani', 'bakal-bayani', [crafts, other], { description: 'Wall art and keychains from scrap metal.', products: 'Metal art, keychains, bottle openers', city: 'Davao City' }],
  ['denim', 'Faye Navarro', 'Denim Diaries', 'denim-diaries', [preloved.id, vintage], { description: 'Reworked and preloved denim, jackets and skirts.', products: 'Jeans, jackets, skirts', city: 'Davao City' }],
  ['marco', 'Marco Dela Cruz', 'Ukay ni Marco', 'ukay-ni-marco', [preloved.id], { description: 'Bale-fresh ukay, priced P50 to P250.', products: 'Shirts, dresses, shorts', city: 'Digos City' }],
  ['tablea', 'Lorna Sabellano', 'Tsokolate Tablea Co.', 'tsokolate-tablea-co', [food], { description: 'Tablea from cacao grown in Davao, plus champorado mix.', products: 'Tablea, champorado mix, cacao nibs', city: 'Davao City' }],
  ['bloom', 'Pia Bautista', 'Bloom and Bark', 'bloom-and-bark', [plants, crafts], { description: 'Handmade macrame planters and starter plants.', products: 'Planters, pothos, snake plants', city: 'Davao City' }],
  ['sticker', 'Jun Aquino', 'Sticker Sari-Sari', 'sticker-sari-sari', [other], { description: 'Vinyl stickers, risograph prints and postcards by local artists.', products: 'Stickers, prints, postcards', city: 'Davao City' }],
  ['herbs', 'Tess Hernandez', 'Binhi Herbs', 'binhi-herbs', [plants], { description: 'Herb seedlings, native vegetables and heirloom seeds.', products: 'Herb seedlings, seeds, compost', city: 'Tagum City' }],
  ['sneaker', 'Mark Llanos', 'Sneaker Swap Davao', 'sneaker-swap-davao', [preloved.id], { description: 'Buy, sell, swap: authentic preloved kicks.', products: 'Sneakers, socks, cleaning kits', city: 'Davao City' }],
  ['kandila', 'Irene Castro', 'Kandila Candle Lab', 'kandila-candle-lab', [crafts], { description: 'Soy candles scented with local calamansi, ylang-ylang and coffee.', products: 'Candles, wax melts', city: 'Davao City' }],
  ['vinyl', 'Noel Pagaduan', 'Retro Vinyl PH', 'retro-vinyl-ph', [vintage, other], { description: 'OPM and city-pop vinyl, cassettes and turntables.', products: 'Records, cassettes, turntables', city: 'Davao City' }],
  ['baked', 'Yna Soriano', 'Baked by Yna', 'baked-by-yna', [food], { description: 'Ube cheese pandesal, cookies and brownies baked fresh.', products: 'Pandesal, cookies, brownies', city: 'Digos City' }],
  ['beads', 'Carlo Ibarra', 'Mindanao Beads', 'mindanao-beads', [crafts], { description: 'Beaded earrings and necklaces in Mindanao patterns.', products: 'Earrings, necklaces, bracelets', city: 'Davao City' }],
  ['liza', 'Liza Ferrer', 'Thrift by Liza', 'thrift-by-liza', [preloved.id], { description: 'Women\'s tops and dresses, washed and pressed.', products: 'Tops, dresses, skirts', city: 'Davao City' }],
  ['mugs', 'Gabby Roxas', 'Mura Mugs', 'mura-mugs', [crafts], { description: 'Wheel-thrown ceramic mugs, bowls and small planters.', products: 'Mugs, bowls, planters', city: 'Davao City' }],
  ['replika', 'Dex Lim', 'Replika Outlet', 'replika-outlet', [preloved.id], { description: 'Branded bags and shoes.', products: 'Bags, shoes', city: 'Davao City' }],
];
const v: Record<string, Awaited<ReturnType<typeof seedVendor>>> = {};
for (const [n, [key, name, shop, slug, cats, bio]] of shops.entries()) {
  const phone = `+63900${String(200 + n).padStart(7, '0')}`;
  v[key] = await seedVendor(`vendor${10 + n}@creavent.test`, name, shop, slug, cats, { ...bio, phone, socialLinks: n % 3 === 0 ? ig(slug) : fb(slug) });
}
await prisma.userRole.updateMany({
  where: { user: { email: 'vendor32@creavent.test' }, role: 'vendor', suspendedAt: null },
  data: { suspendedAt: new Date(Date.now() - 6 * day), suspendedById: adminUser.id, suspensionReason: 'Selling counterfeit goods' },
});

// Slots are booked in order from `start`, one label per slot, so a vendor with
// two slots gets two neighbours.
const labelsFrom = (prefix: string, start: number, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}-${String(start + i).padStart(2, '0')}`);
type Booking = [vendor: { id: string }, categoryId: string, count: number, state?: AssignmentState];
async function book(eventSlug: string, prefix: string, start: number, assignedDaysAgo: number, bookings: Booking[]) {
  let next = start;
  for (const [vendorProfile, categoryId, count, state = 'reserved'] of bookings) {
    await seedAssignment(vendorProfile.id, categoryId, labelsFrom(prefix, next, count), state, eventSlug, state === 'waiting' || state === 'overdue' ? undefined : assignedDaysAgo);
    next += count;
  }
}

// Applications at an event, in the state the organizer would see them.
type Kind = 'submitted' | 'approved' | 'declined' | 'withdrawn';
type Applicant = [vendor: { id: string }, categoryId: string, kind: Kind, extra?: { preferred?: string[]; note?: string; decision?: string; slots?: number }];
async function applications(eventSlug: string, list: Applicant[]) {
  const target = await prisma.event.findUniqueOrThrow({ where: { slug: eventSlug }, include: { organizerProfile: true } });
  const owner = { decidedById: target.organizerProfile!.userId, decidedAt: new Date(Date.now() - day) };
  for (const [n, [vendorProfile, categoryId, kind, extra = {}]] of list.entries()) {
    await application(vendorProfile.id, eventSlug, categoryId, {
      preferredLabels: extra.preferred,
      vendorNote: extra.note,
      slotsRequested: extra.slots ?? 1,
      daysAgo: (n * 2) % 7 + 1,
      ...(kind === 'submitted' ? {} : kind === 'withdrawn' ? { status: 'withdrawn', withdrawnAt: new Date(Date.now() - day) } : { status: kind, ...owner }),
      ...(kind === 'declined' ? { decisionNote: extra.decision ?? 'Thank you for applying. We have enough stalls in your category.' } : {}),
    });
  }
}

// Past markets, most recent first. Completed events keep their bookings, so
// vendor pages show where each shop has sold.
const finished = {
  ...announced,
  status: 'completed' as const,
  openedToVendorsAt: new Date(Date.now() - 70 * day),
  announcedAt: new Date(Date.now() - 55 * day),
};
const sunday = (weeks: number) => plus(saturday(weeks), 1);
const past = (date: string, startTime = '17:00') => ({
  startsAt: at(date, startTime),
  endsAt: at(date, '22:00'),
  completedAt: at(date, '22:00'),
});

await event('organizer6@creavent.test', 'buhangin-green-market-october', {
  name: 'Buhangin Green Market, October',
  description: 'Plants, zero-waste goods and slow food on the plaza.',
  ...finished,
  startsAt: at(sunday(-2), '08:00'),
  endsAt: at(sunday(-2), '14:00'),
  completedAt: at(sunday(-2), '14:00'),
  ...venue('Lubi Plaza', 'Buhangin Proper'),
  vendorContactInfo: 'Ian Pelayo · 0900 000 0104',
  policyText: policy,
  defaultSlotPrice: 450,
  categories: { create: [{ categoryId: plants, maxVendors: 8 }, { categoryId: crafts, maxVendors: 4 }, { categoryId: food, maxVendors: 3 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Ian P.', accountName: 'Ian P.', accountNumber: '0900 000 0104', sortOrder: 0 }] },
  slots: { create: row('G', 10, 'Plaza', '2 × 2 m', 0) },
});
await book('buhangin-green-market-october', 'G', 1, 12, [[v.cactus, plants, 1], [v.herbs, plants, 1], [v.bloom, plants, 2], [tanim, plants, 1], [v.mugs, crafts, 1]]);

await event('organizer2@creavent.test', 'ukay-sunday-october', {
  name: 'Ukay Sunday sa Lilom Park, October',
  description: 'Sunday morning ukay-ukay under the trees at Lilom Park.',
  ...finished,
  startsAt: at(sunday(-3), '07:00'),
  endsAt: at(sunday(-3), '13:00'),
  completedAt: at(sunday(-3), '13:00'),
  ...venue('Lilom Park', 'Palma Gil Street, Poblacion'),
  vendorContactInfo: 'Text 0900 000 0142',
  policyText: policy,
  defaultSlotPrice: 500,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }] },
  paymentMethods: gcash,
  slots: { create: row('P', 12, 'Park lane', '2 × 2 m', 0) },
});
await book('ukay-sunday-october', 'P', 1, 20, [[thrift, preloved.id, 1], [v.marco, preloved.id, 1], [v.liza, preloved.id, 1], [v.denim, preloved.id, 1], [kalye, preloved.id, 1], [v.sneaker, preloved.id, 1], [profile, preloved.id, 1], [v.sulyap, vintage, 1]]);

await event('organizer4@creavent.test', 'digos-night-bazaar-october', {
  name: 'Digos Night Bazaar, October',
  description: 'Food, ukay and crafts around Bitoon Plaza, with an acoustic stage.',
  ...finished,
  ...past(saturday(-4)),
  ...venue('Bitoon Plaza', 'Rizal Avenue, Zone 2', 'Digos City', 'Davao del Sur'),
  vendorContactInfo: 'Randy Monteza · 0900 000 0102',
  policyText: policy,
  defaultSlotPrice: 600,
  categories: { create: [{ categoryId: food, maxVendors: 8 }, { categoryId: preloved.id, maxVendors: 6 }, { categoryId: plants, maxVendors: 3 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Randy M.', accountName: 'Randy M.', accountNumber: '0900 000 0102', sortOrder: 0 }] },
  slots: { create: row('D', 14, 'Plaza ring', '2 × 2 m', 0) },
});
await book('digos-night-bazaar-october', 'D', 1, 26, [[v.kape, food, 1], [v.puto, food, 1], [v.tablea, food, 1], [v.baked, food, 1], [v.durian, food, 1], [v.marco, preloved.id, 1], [v.liza, preloved.id, 1], [v.denim, preloved.id, 1], [v.sneaker, preloved.id, 1], [v.cactus, plants, 1], [v.herbs, plants, 1]]);

await event('organizer3@creavent.test', 'davao-makers-market-october', {
  name: 'Davao Makers Market, October',
  description: 'Our monthly curated craft market: 40 makers, one hall.',
  ...finished,
  ...past(saturday(-5), '10:00'),
  endsAt: at(saturday(-5), '19:00'),
  completedAt: at(saturday(-5), '19:00'),
  ...venue('Kahoy Trade Hall', 'Ecoland Drive, Matina'),
  vendorContactInfo: 'Bea Cortes · 0900 000 0101',
  policyText: policy,
  defaultSlotPrice: 900,
  categories: { create: [{ categoryId: crafts, maxVendors: 20 }, { categoryId: food, maxVendors: 6 }, { categoryId: plants, maxVendors: 4 }, { categoryId: other, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Davao Makers', accountName: 'Bea C.', accountNumber: '0900 000 0101', sortOrder: 0 }, { channel: 'maya', label: 'Maya, Davao Makers', accountName: 'Bea C.', accountNumber: '0900 000 0101', sortOrder: 1 }] },
  slots: { create: row('M', 16, 'Hall floor', '2 × 2 m', 0) },
});
await book('davao-makers-market-october', 'M', 1, 33, [[habi, crafts, 1], [paper, crafts, 1], [tahi, crafts, 1], [v.hablon, crafts, 1], [v.mugs, crafts, 1], [v.kandila, crafts, 1], [v.beads, crafts, 1], [v.bakal, crafts, 1], [v.sticker, other, 1], [v.bloom, plants, 1], [bulak, crafts, 1], [v.laruan, crafts, 1]]);

await event('organizer5@creavent.test', 'tagum-weekend-market-opening', {
  name: 'Tagum Weekend Market, Opening',
  description: 'The first Tagum Weekend Market: farmers, makers and food stalls at Kalamansi Open Grounds.',
  ...finished,
  startsAt: at(saturday(-6), '08:00'),
  endsAt: at(sunday(-6), '18:00'),
  completedAt: at(sunday(-6), '18:00'),
  ...venue('Kalamansi Open Grounds', 'Mabini Street', 'Tagum City', 'Davao del Norte'),
  vendorContactInfo: 'Cheche Valdez · 0900 000 0103',
  policyText: policy,
  defaultSlotPrice: 700,
  categories: { create: [{ categoryId: food, maxVendors: null }, { categoryId: crafts, maxVendors: null }, { categoryId: plants, maxVendors: null }, { categoryId: books, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Cheche V.', accountName: 'Cheche V.', accountNumber: '0900 000 0103', sortOrder: 0 }] },
  slots: { create: row('T', 12, 'Grounds', '2 × 2 m', 0) },
});
await book('tagum-weekend-market-opening', 'T', 1, 38, [[v.kape, food, 1], [v.puto, food, 1], [v.pages, books, 1], [v.laruan, books, 1], [v.hablon, crafts, 1], [v.kandila, crafts, 1], [v.herbs, plants, 1], [v.cactus, plants, 1]]);

await event('organizer@creavent.test', 'matina-night-flea-september', {
  name: 'Matina Night Flea, September',
  description: 'Our September night market.',
  ...finished,
  ...past(saturday(-8)),
  endsAt: at(saturday(-8), '23:00'),
  completedAt: at(saturday(-8), '23:00'),
  ...venue('Sampaguita Event Grounds', 'MacArthur Highway, Matina'),
  vendorContactInfo: contact,
  policyText: policy,
  defaultSlotPrice: 800,
  categories: { create: [{ categoryId: preloved.id, maxVendors: 12 }, { categoryId: vintage, maxVendors: 6 }, { categoryId: food, maxVendors: 6 }] },
  paymentMethods: gcash,
  slots: { create: [...row('A', 10, 'Main walkway', '2 × 2 m', 0), ...row('B', 6, 'Entrance', '3 × 3 m', 10, 1500)] },
});
await book('matina-night-flea-september', 'A', 1, 60, [[profile, preloved.id, 1], [kalye, preloved.id, 1], [v.denim, preloved.id, 1], [v.marco, preloved.id, 1], [v.liza, preloved.id, 1], [v.sulyap, vintage, 1], [v.sneaker, preloved.id, 1]]);
await book('matina-night-flea-september', 'B', 1, 60, [[v.kape, food, 1], [v.baked, food, 1], [v.puto, food, 2]]);

await event('organizer3@creavent.test', 'kadayawan-makers-fair', {
  name: 'Kadayawan Makers Fair',
  description: 'Two days of Mindanao makers during Kadayawan: weaving, beadwork, ceramics and food.',
  ...finished,
  startsAt: at(saturday(-12), '10:00'),
  endsAt: at(plus(saturday(-12), 1), '20:00'),
  completedAt: at(plus(saturday(-12), 1), '20:00'),
  ...venue('Tagpo Fair Grounds', 'San Pedro Street, Poblacion'),
  vendorContactInfo: 'Bea Cortes · 0900 000 0101',
  policyText: policy,
  defaultSlotPrice: 1200,
  categories: { create: [{ categoryId: crafts, maxVendors: null }, { categoryId: food, maxVendors: 8 }, { categoryId: plants, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Davao Makers', accountName: 'Bea C.', accountNumber: '0900 000 0101', sortOrder: 0 }] },
  slots: { create: row('C', 20, 'Fair grounds', '3 × 3 m', 0) },
}, 'bazaar');
await book('kadayawan-makers-fair', 'C', 1, 80, [[v.hablon, crafts, 2], [v.bakal, crafts, 1], [v.beads, crafts, 1], [v.mugs, crafts, 1], [v.kandila, crafts, 1], [habi, crafts, 2], [paper, crafts, 1], [tahi, crafts, 1], [v.bloom, plants, 1], [v.sticker, crafts, 1], [v.tablea, food, 1], [v.durian, food, 1], [v.puto, food, 1], [v.baked, food, 1]]);

await event('suspended@creavent.test', 'baratilyo-pop-up-september', {
  name: 'Baratilyo Bazaar, September',
  description: 'A one-day pop-up shop.',
  ...finished,
  ...past(saturday(-9), '10:00'),
  ...venue('Kawayan Arcade Annex', 'J.P. Laurel Avenue, Bajada'),
  vendorContactInfo: 'Text 0900 000 0188',
  policyText: policy,
  defaultSlotPrice: 700,
  categories: { create: [{ categoryId: vintage, maxVendors: null }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Eli N.', accountName: 'Eli N.', accountNumber: '0900 000 0188', sortOrder: 0 }] },
  slots: { create: row('Z', 6, 'Annex', '2 × 2 m', 0) },
}, 'bazaar');
await book('baratilyo-pop-up-september', 'Z', 1, 63, [[v.sulyap, vintage, 1], [v.vinyl, vintage, 1]]);

// This week and the next three: announced, partly or mostly filled.
await event('organizer3@creavent.test', 'davao-makers-market-november', {
  name: 'Davao Makers Market, November',
  description: 'Forty makers under one roof: woven goods, ceramics, candles, prints and coffee. Free entry, with a kids\' craft corner from 2 PM.',
  ...announced,
  startsAt: at(saturday(1), '10:00'),
  endsAt: at(saturday(1), '19:00'),
  ...venue('Kahoy Trade Hall', 'Ecoland Drive, Matina'),
  vendorContactInfo: 'Bea Cortes · 0900 000 0101',
  ingressInfo: 'From 7 AM, loading dock at the back',
  policyText: policy,
  defaultSlotPrice: 900,
  categories: { create: [{ categoryId: crafts, maxVendors: 20 }, { categoryId: food, maxVendors: 6 }, { categoryId: plants, maxVendors: 4 }, { categoryId: other, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Davao Makers', accountName: 'Bea C.', accountNumber: '0900 000 0101', sortOrder: 0 }, { channel: 'maya', label: 'Maya, Davao Makers', accountName: 'Bea C.', accountNumber: '0900 000 0101', sortOrder: 1 }] },
  slots: { create: row('M', 24, 'Hall floor', '2 × 2 m', 0) },
});
await book('davao-makers-market-november', 'M', 1, 9, [
  [habi, crafts, 2], [paper, crafts, 1], [tahi, crafts, 1], [v.hablon, crafts, 2], [v.mugs, crafts, 1], [v.kandila, crafts, 1], [v.beads, crafts, 1], [v.bakal, crafts, 1],
  [v.sticker, other, 1], [v.bloom, plants, 1], [v.laruan, crafts, 1], [bulak, crafts, 1], [v.tablea, food, 1], [v.baked, food, 1], [v.vinyl, other, 1],
  [v.durian, food, 1, 'waiting'], [v.cactus, plants, 1, 'waiting'], [v.puto, food, 1, 'overdue'],
]);

await event('organizer4@creavent.test', 'digos-night-bazaar-november', {
  name: 'Digos Night Bazaar, November',
  description: 'Back at the plaza: grilled everything, ukay-ukay, plants and an acoustic stage until 10.',
  ...announced,
  startsAt: at(saturday(2), '16:00'),
  endsAt: at(saturday(2), '22:00'),
  ...venue('Bitoon Plaza', 'Rizal Avenue, Zone 2', 'Digos City', 'Davao del Sur'),
  vendorContactInfo: 'Randy Monteza · 0900 000 0102',
  policyText: policy,
  defaultSlotPrice: 600,
  categories: { create: [{ categoryId: food, maxVendors: 8 }, { categoryId: preloved.id, maxVendors: 6 }, { categoryId: plants, maxVendors: 3 }, { categoryId: crafts, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Randy M.', accountName: 'Randy M.', accountNumber: '0900 000 0102', sortOrder: 0 }, { channel: 'bank', label: 'Bank transfer, Randy Monteza', accountName: 'Randy Monteza', accountNumber: '0000 0000 02', notes: 'BDO savings', sortOrder: 1 }] },
  slots: { create: row('D', 18, 'Plaza ring', '2 × 2 m', 0) },
});
await book('digos-night-bazaar-november', 'D', 1, 7, [
  [v.kape, food, 1], [v.puto, food, 1], [v.tablea, food, 1], [v.baked, food, 1], [v.durian, food, 1], [v.marco, preloved.id, 1], [v.liza, preloved.id, 1],
  [v.sneaker, preloved.id, 1], [v.cactus, plants, 1], [v.herbs, plants, 1], [v.denim, preloved.id, 1], [v.sulyap, vintage, 1], [profile, preloved.id, 1, 'waiting'],
]);

await event('organizer5@creavent.test', 'tagum-weekend-market-november', {
  name: 'Tagum Weekend Market, November',
  description: 'Two days of farm produce, handmade goods and street food at Kalamansi Open Grounds.',
  ...announced,
  startsAt: at(saturday(1), '08:00'),
  endsAt: at(sunday(1), '18:00'),
  ...venue('Kalamansi Open Grounds', 'Mabini Street', 'Tagum City', 'Davao del Norte'),
  vendorContactInfo: 'Cheche Valdez · 0900 000 0103',
  policyText: policy,
  defaultSlotPrice: 700,
  categories: { create: [{ categoryId: food, maxVendors: null }, { categoryId: crafts, maxVendors: null }, { categoryId: plants, maxVendors: null }, { categoryId: books, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Cheche V.', accountName: 'Cheche V.', accountNumber: '0900 000 0103', sortOrder: 0 }] },
  slots: { create: row('T', 20, 'Grounds', '2 × 2 m', 0) },
});
await book('tagum-weekend-market-november', 'T', 1, 8, [
  [v.pages, books, 1], [v.laruan, books, 1], [v.hablon, crafts, 1], [v.kandila, crafts, 1], [v.kape, food, 1], [v.puto, food, 1], [v.herbs, plants, 2], [v.bloom, plants, 1],
  [v.baked, food, 1, 'waiting'], [v.beads, crafts, 1, 'waiting'],
]);

await event('organizer6@creavent.test', 'buhangin-green-market-november', {
  name: 'Buhangin Green Market, November',
  description: 'Plants, refills and slow food on the plaza. Bring your own containers.',
  ...announced,
  startsAt: at(sunday(2), '08:00'),
  endsAt: at(sunday(2), '14:00'),
  ...venue('Lubi Plaza', 'Buhangin Proper'),
  vendorContactInfo: 'Ian Pelayo · 0900 000 0104',
  policyText: policy,
  defaultSlotPrice: 450,
  categories: { create: [{ categoryId: plants, maxVendors: 8 }, { categoryId: crafts, maxVendors: 4 }, { categoryId: food, maxVendors: 3 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Ian P.', accountName: 'Ian P.', accountNumber: '0900 000 0104', sortOrder: 0 }] },
  slots: { create: row('G', 14, 'Plaza', '2 × 2 m', 0) },
});
await book('buhangin-green-market-november', 'G', 1, 6, [[v.cactus, plants, 1], [v.herbs, plants, 1], [v.bloom, plants, 2], [tanim, plants, 1], [v.mugs, crafts, 1], [v.kandila, crafts, 1], [v.kape, food, 1], [v.hablon, crafts, 1, 'waiting']]);

// More vendors at the Phase 4 events, so those pages look lived in.
// A-03, A-05, A-07, B-01, B-02 and B-04 are taken above.
await book('matina-night-flea', 'A', 1, 6, [[v.marco, preloved.id, 2]]);
await book('matina-night-flea', 'A', 4, 6, [[v.denim, preloved.id, 1]]);
await book('matina-night-flea', 'A', 6, 6, [[v.sulyap, vintage, 1]]);
await book('matina-night-flea', 'A', 8, 6, [[v.liza, preloved.id, 1], [v.sneaker, preloved.id, 1, 'waiting']]);
await book('ukay-sunday-lilom-park', 'P', 1, 6, [[v.liza, preloved.id, 1]]);
await book('ukay-sunday-lilom-park', 'P', 3, 6, [[v.marco, preloved.id, 1], [v.denim, preloved.id, 1], [v.sneaker, preloved.id, 1], [profile, preloved.id, 1]]);
await book('pasalubong-and-handmade-fair', 'C', 1, 5, [[v.hablon, crafts, 2], [v.beads, crafts, 1], [v.kandila, crafts, 1], [v.mugs, crafts, 1], [v.bakal, crafts, 1]]);
await book('pasalubong-and-handmade-fair', 'C', 8, 5, [[v.tablea, food, 1], [v.baked, food, 1], [v.puto, food, 1], [v.durian, food, 1], [paper, crafts, 1, 'waiting']]);
await book('plantita-pop-up', 'G', 1, 4, [[v.cactus, plants, 1], [v.herbs, plants, 1], [v.bloom, plants, 2], [tanim, plants, 1]]);

// Open to vendors: applications in every state, for the organizer's queue.
await event('organizer2@creavent.test', 'tiangge-christmas-bazaar', {
  name: 'Tiangge Christmas Bazaar',
  description: 'The biggest Christmas bazaar in Poblacion: three nights of gifts, ukay, crafts and food. Vendors pick the slots they prefer and the organizer assigns them.',
  startsAt: at(plus(saturday(5), -1), '15:00'),
  endsAt: at(plus(saturday(5), 1), '23:00'),
  ...venue('Tagpo Fair Grounds', 'San Pedro Street, Poblacion'),
  vendorContactInfo: 'Text 0900 000 0142',
  applicationsCloseAt: at(plus(saturday(3), 5), '23:59'),
  policyText: policy,
  status: 'open_to_vendors',
  openedToVendorsAt: new Date(Date.now() - 6 * day),
  applicationsOpen: true,
  slotMode: 'vendor_preference',
  slotPriceVisibility: 'all_vendors',
  maxSlotsPerVendor: 2,
  defaultSlotPrice: 1500,
  categories: { create: [{ categoryId: preloved.id, maxVendors: 10 }, { categoryId: crafts, maxVendors: 10 }, { categoryId: vintage, maxVendors: 4 }, { categoryId: food, maxVendors: 8 }, { categoryId: plants, maxVendors: 3 }] },
  documents: { create: [{ name: 'Barangay business clearance', sortOrder: 0 }, { name: 'Sanitary permit', categoryId: food, sortOrder: 1 }] },
  paymentMethods: gcash,
  slots: { create: [...row('H', 20, 'Main hall', '3 × 3 m', 0), ...row('F', 8, 'Food row', '3 × 3 m', 20, 1800).map((s) => ({ ...s, note: 'With power' }))] },
}, 'bazaar');
await book('tiangge-christmas-bazaar', 'H', 1, 3, [[habi, crafts, 2], [paper, crafts, 1], [tahi, crafts, 1], [bulak, crafts, 1], [v.bakal, crafts, 1, 'waiting']]);
await applications('tiangge-christmas-bazaar', [
  [v.sulyap, vintage, 'submitted', { preferred: ['H-07'], note: 'Vintage cameras need a table near a wall.' }],
  [v.denim, preloved.id, 'submitted', { preferred: ['H-08'] }],
  [v.marco, preloved.id, 'submitted', { preferred: ['H-09', 'H-10'], slots: 2, note: 'I bring two racks, so I need neighbouring slots.' }],
  [v.liza, preloved.id, 'submitted', { preferred: ['H-11'] }],
  [v.sneaker, preloved.id, 'submitted', { preferred: ['H-12'] }],
  [v.hablon, crafts, 'submitted', { preferred: ['H-13', 'H-14'], slots: 2 }],
  [v.kandila, crafts, 'submitted', { preferred: ['H-15'] }],
  [v.beads, crafts, 'submitted', { preferred: ['H-16'] }],
  [v.mugs, crafts, 'submitted', { preferred: ['H-17'], note: 'Fragile goods, away from the entrance please.' }],
  [v.tablea, food, 'submitted', { preferred: ['F-01'] }],
  [v.baked, food, 'submitted', { preferred: ['F-02'] }],
  [v.durian, food, 'submitted', { preferred: ['F-03'] }],
  [v.puto, food, 'submitted', { preferred: ['F-04'] }],
  [v.kape, food, 'submitted', { preferred: ['F-05'], note: 'I need power for the espresso machine.' }],
  [v.cactus, plants, 'submitted', { preferred: ['H-18'] }],
  [profile, preloved.id, 'submitted', { preferred: ['H-19'], note: 'First time at this bazaar.' }],
  [kalye, preloved.id, 'approved', { preferred: ['H-20'] }],
  [thrift, preloved.id, 'approved'],
  [v.vinyl, vintage, 'declined', { decision: 'We are full on records, but please apply to our next event.' }],
  [v.herbs, plants, 'withdrawn'],
]);

await event('organizer3@creavent.test', 'makers-christmas-pop-up', {
  name: 'Makers Christmas Pop-up',
  description: 'A one-day pop-up of gift-ready crafts, ten days before Christmas.',
  startsAt: at(saturday(4), '10:00'),
  endsAt: at(saturday(4), '20:00'),
  ...venue('Kalachuchi Arcade', 'J.P. Laurel Avenue, Bajada'),
  vendorContactInfo: 'Bea Cortes · 0900 000 0101',
  applicationsCloseAt: at(plus(saturday(3), 3), '23:59'),
  policyText: policy,
  status: 'open_to_vendors',
  openedToVendorsAt: new Date(Date.now() - 4 * day),
  applicationsOpen: true,
  defaultSlotPrice: 1000,
  categories: { create: [{ categoryId: crafts, maxVendors: 10 }, { categoryId: other, maxVendors: 2 }] },
  documents: { create: [{ name: 'Valid ID', sortOrder: 0 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Davao Makers', accountName: 'Bea C.', accountNumber: '0900 000 0101', sortOrder: 0 }] },
  slots: { create: row('K', 12, 'Garden court', '2 × 2 m', 0) },
}, 'bazaar');
await book('makers-christmas-pop-up', 'K', 1, 2, [[habi, crafts, 1], [v.mugs, crafts, 1], [v.kandila, crafts, 1], [v.hablon, crafts, 1, 'waiting']]);
await applications('makers-christmas-pop-up', [
  [v.beads, crafts, 'approved'],
  [v.bakal, crafts, 'approved'],
  [paper, crafts, 'submitted', { note: 'Journals and a card-making corner.' }],
  [tahi, crafts, 'submitted'],
  [v.bloom, crafts, 'submitted'],
  [v.sticker, other, 'submitted'],
  [v.laruan, crafts, 'submitted'],
  [bulak, crafts, 'declined', { decision: 'We already have two floral stalls.' }],
  [v.vinyl, other, 'withdrawn'],
]);

await event('organizer5@creavent.test', 'tagum-pasko-market', {
  name: 'Tagum Pasko Market',
  description: 'Christmas market with parol makers, farm gifts and food, at Kalamansi Open Grounds.',
  startsAt: at(saturday(3), '09:00'),
  endsAt: at(sunday(3), '20:00'),
  ...venue('Kalamansi Open Grounds', 'Mabini Street', 'Tagum City', 'Davao del Norte'),
  vendorContactInfo: 'Cheche Valdez · 0900 000 0103',
  applicationsCloseAt: at(plus(saturday(2), 4), '23:59'),
  policyText: policy,
  status: 'open_to_vendors',
  openedToVendorsAt: new Date(Date.now() - 9 * day),
  applicationsOpen: true,
  defaultSlotPrice: 800,
  categories: { create: [{ categoryId: food, maxVendors: 10 }, { categoryId: crafts, maxVendors: 10 }, { categoryId: plants, maxVendors: 4 }, { categoryId: books, maxVendors: 3 }] },
  documents: { create: [{ name: 'Barangay business clearance', sortOrder: 0 }, { name: 'Sanitary permit', categoryId: food, sortOrder: 1 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Cheche V.', accountName: 'Cheche V.', accountNumber: '0900 000 0103', sortOrder: 0 }] },
  slots: { create: row('N', 16, 'Grounds', '2 × 2 m', 0) },
});
await book('tagum-pasko-market', 'N', 1, 4, [[v.durian, food, 1], [v.bloom, plants, 1, 'waiting']]);
await applications('tagum-pasko-market', [
  [v.hablon, crafts, 'approved'],
  [v.cactus, plants, 'approved'],
  [v.kape, food, 'submitted'],
  [v.puto, food, 'submitted'],
  [v.tablea, food, 'submitted'],
  [v.baked, food, 'submitted'],
  [v.pages, books, 'submitted'],
  [v.laruan, books, 'submitted', { slots: 1, note: 'Wooden toys, safe for kids.' }],
  [v.kandila, crafts, 'submitted'],
  [v.beads, crafts, 'submitted'],
  [v.mugs, crafts, 'declined', { decision: 'Our venue has no place for kilns or heavy goods this time.' }],
]);

await event('organizer4@creavent.test', 'digos-new-year-countdown', {
  name: 'Digos New Year Countdown Market',
  description: 'Food, party goods and a midnight countdown at the plaza.',
  startsAt: at('2026-12-31', '16:00'),
  endsAt: at('2026-12-31', '23:59'),
  ...venue('Bitoon Plaza', 'Rizal Avenue, Zone 2', 'Digos City', 'Davao del Sur'),
  vendorContactInfo: 'Randy Monteza · 0900 000 0102',
  applicationsCloseAt: at('2026-12-20', '23:59'),
  policyText: policy,
  status: 'open_to_vendors',
  openedToVendorsAt: new Date(Date.now() - 2 * day),
  applicationsOpen: true,
  defaultSlotPrice: 900,
  categories: { create: [{ categoryId: food, maxVendors: 10 }, { categoryId: preloved.id, maxVendors: 6 }, { categoryId: other, maxVendors: 4 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Randy M.', accountName: 'Randy M.', accountNumber: '0900 000 0102', sortOrder: 0 }] },
  slots: { create: row('D', 20, 'Plaza ring', '2 × 2 m', 0) },
});
await book('digos-new-year-countdown', 'D', 1, 1, [[v.sulyap, vintage, 1]]);
await applications('digos-new-year-countdown', [
  [v.liza, preloved.id, 'approved'],
  [v.puto, food, 'submitted'],
  [v.kape, food, 'submitted'],
  [v.tablea, food, 'submitted'],
  [v.durian, food, 'submitted'],
  [v.baked, food, 'submitted'],
  [v.sneaker, preloved.id, 'submitted'],
  [v.denim, preloved.id, 'submitted'],
  [v.marco, preloved.id, 'declined', { decision: 'We have enough ukay stalls for this one.' }],
]);

// The Phase 3 events get a bigger queue and a few paid vendors.
await applications('lanang-holiday-flea', [
  [v.sulyap, vintage, 'submitted', { preferred: ['B-05'], note: 'Cameras and homeware, one table.' }],
  [v.denim, preloved.id, 'submitted', { preferred: ['B-06', 'B-07'], slots: 2 }],
  [v.liza, preloved.id, 'submitted', { preferred: ['A-08'] }],
  [v.hablon, crafts, 'submitted', { preferred: ['B-08'] }],
  [v.kandila, crafts, 'submitted', { preferred: ['A-09'] }],
  [v.tablea, food, 'submitted', { preferred: ['F-01'] }],
  [v.baked, food, 'submitted', { preferred: ['F-02'], note: 'I need an outlet for the oven.' }],
  [v.sneaker, preloved.id, 'approved', { preferred: ['B-09'] }],
]);
await book('lanang-holiday-flea', 'F', 3, 5, [[v.puto, food, 1], [v.kape, food, 1, 'waiting']]);
await book('bajada-christmas-flea', 'C', 1, 9, [[v.marco, preloved.id, 1], [v.liza, preloved.id, 1], [v.denim, preloved.id, 1], [v.sneaker, preloved.id, 1], [v.hablon, crafts, 1], [kalye, preloved.id, 1]]);

// Drafts at different stages.
await event('organizer3@creavent.test', 'valentines-heart-market', {
  name: "Valentine's Heart Market",
  description: 'A market of handmade gifts for February 14.',
  startsAt: at('2027-02-13', '10:00'),
  endsAt: at('2027-02-14', '19:00'),
});
await event('organizer5@creavent.test', 'tagum-toy-swap', {
  name: 'Tagum Toy Swap',
  description: 'Bring a toy, take a toy, buy secondhand books.',
  startsAt: at('2027-01-23', '09:00'),
  endsAt: at('2027-01-23', '15:00'),
  ...venue('Libro Reading Hall', 'Rizal Street', 'Tagum City', 'Davao del Norte'),
  vendorContactInfo: 'Cheche Valdez · 0900 000 0103',
  defaultSlotPrice: 300,
  categories: { create: [{ categoryId: books, maxVendors: null }] },
});
await event('organizer6@creavent.test', 'buhangin-summer-plant-sale', {
  name: 'Buhangin Summer Plant Sale',
  description: 'Seedlings, pots and soil mixes before the dry season.',
  startsAt: at('2027-03-07', '08:00'),
  endsAt: at('2027-03-07', '14:00'),
  ...venue('Lubi Plaza', 'Buhangin Proper'),
  vendorContactInfo: 'Ian Pelayo · 0900 000 0104',
  policyText: policy,
  defaultSlotPrice: 450,
  categories: { create: [{ categoryId: plants, maxVendors: 10 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Ian P.', accountName: 'Ian P.', accountNumber: '0900 000 0104', sortOrder: 0 }] },
  slots: { create: row('G', 12, 'Plaza', '2 × 2 m', 0) },
});
await event('pending4@creavent.test', 'catalunan-weekend-flea', {
  name: 'Catalunan Weekend Flea',
  description: 'A neighborhood flea market at the community hall, new this year.',
  startsAt: at('2027-02-20', '08:00'),
  endsAt: at('2027-02-21', '17:00'),
  ...venue('Dapdap Community Hall', 'Catalunan Grande'),
  vendorContactInfo: 'Text 0900 000 0166',
  policyText: policy,
  defaultSlotPrice: 400,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }, { categoryId: food, maxVendors: 6 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Ronnel A.', accountName: 'Ronnel A.', accountNumber: '0900 000 0166', sortOrder: 0 }] },
  slots: { create: row('F', 14, 'Community hall', '2 × 2 m', 0) },
});

// Canceled after announcing: paid vendors are refunded, others were let go.
await event('organizer4@creavent.test', 'digos-rainy-night-market', {
  name: 'Digos Rainy Night Market',
  description: 'A night market at the plaza.',
  ...announced,
  status: 'canceled',
  startsAt: at(plus(saturday(0), -1), '16:00'),
  endsAt: at(plus(saturday(0), -1), '22:00'),
  ...venue('Bitoon Plaza', 'Rizal Avenue, Zone 2', 'Digos City', 'Davao del Sur'),
  vendorContactInfo: 'Randy Monteza · 0900 000 0102',
  policyText: policy,
  canceledAt: new Date(Date.now() - 2 * day),
  cancelReason: 'The city issued a flood warning for the plaza this week.',
  defaultSlotPrice: 600,
  categories: { create: [{ categoryId: food, maxVendors: 8 }, { categoryId: preloved.id, maxVendors: 6 }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Randy M.', accountName: 'Randy M.', accountNumber: '0900 000 0102', sortOrder: 0 }] },
  slots: { create: row('R', 10, 'Plaza ring', '2 × 2 m', 0) },
});
await book('digos-rainy-night-market', 'R', 1, 6, [[v.kape, food, 1, 'canceled'], [v.puto, food, 1, 'canceled'], [v.marco, preloved.id, 1, 'canceled'], [v.baked, food, 1, 'canceled'], [v.tablea, food, 1, 'released'], [v.durian, food, 1, 'removed']]);

// Hidden by the admin, with its organizer suspended: no public page.
await event('suspended@creavent.test', 'baratilyo-mega-sale', {
  name: 'Mega Sale: Branded Everything',
  description: 'Branded bags and shoes at 90% off.',
  ...announced,
  startsAt: at(saturday(3), '10:00'),
  endsAt: at(saturday(3), '20:00'),
  ...venue('Kawayan Arcade Annex', 'J.P. Laurel Avenue, Bajada'),
  vendorContactInfo: 'Text 0900 000 0188',
  policyText: policy,
  moderationState: 'hidden',
  moderatedAt: new Date(Date.now() - 4 * day),
  moderatedById: adminUser.id,
  moderationReason: 'Listing promises branded goods at prices that suggest counterfeits',
  defaultSlotPrice: 700,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }] },
  paymentMethods: { create: [{ channel: 'gcash', label: 'GCash, Eli N.', accountName: 'Eli N.', accountNumber: '0900 000 0188', sortOrder: 0 }] },
  slots: { create: row('Z', 8, 'Annex', '2 × 2 m', 0) },
}, 'bazaar');
await book('baratilyo-mega-sale', 'Z', 1, 9, [[v.replika, preloved.id, 2, 'reserved']]);

// ─── Phase 5: reports and moderation ───────────────────────────────────────
// Open, grouped by target, oldest first:
//   Ukay Sunday sa Lilom Park     2 reports: the report button (vendor@) and a
//                                 support email added by the admin
//   Kalye Kicks (vendor7@)        1 user report from organizer2@
//   Kadayawan Rain Market         1 report from the support inbox
// Resolved: a dismissed report about Matina Night Flea, and the 2 reports that
// hid Mega Sale: Branded Everything and suspended suspended@ (with their audit
// log rows). vendor32@'s vendor role is suspended.
if ((await prisma.report.count()) === 0) {
  const eventId = async (slug: string) => (await prisma.event.findUniqueOrThrow({ where: { slug } })).id;
  const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  const ago = (days: number, hours = 0) => new Date(Date.now() - days * day - hours * 3_600_000);
  const ukay = await eventId('ukay-sunday-lilom-park');
  const rain = await eventId('kadayawan-rain-market');
  const matina = await eventId('matina-night-flea');
  const mega = await eventId('baratilyo-mega-sale');
  const reports: Prisma.ReportCreateManyInput[] = [
    { source: 'report_button', reporterUserId: vendor.id, targetType: 'event', targetEventId: ukay, reason: 'scam', details: 'They asked for a ₱500 reservation through a personal GCash before I could apply.', createdAt: ago(3, 4) },
    { source: 'support_email', reporterEmail: 'buyer.toril@example.com', createdById: adminUser.id, targetType: 'event', targetEventId: ukay, reason: 'fake_account', details: 'The photos on this page are from a different market last year.', createdAt: ago(2, 6) },
    { source: 'report_button', reporterUserId: await userId('organizer2@creavent.test'), targetType: 'user', targetUserId: await userId('vendor7@creavent.test'), reason: 'scam', details: 'Took a ₱500 deposit for shoes at our last market and never showed up.', createdAt: ago(2) },
    { source: 'support_email', reporterEmail: 'visitor.dvo@example.com', createdById: adminUser.id, targetType: 'event', targetEventId: rain, reason: 'other', details: 'Is this event still on? The page says canceled but the organizer posted it again.', createdAt: ago(0, 5) },
    { source: 'report_button', reporterUserId: await userId('vendor2@creavent.test'), targetType: 'event', targetEventId: matina, reason: 'inappropriate_content', details: 'One of the photos looks edited.', createdAt: ago(9), status: 'dismissed', actionTaken: 'none', resolvedById: adminUser.id, resolvedAt: ago(8), resolutionNote: 'Checked the photos against the organizer page. Same venue, nothing wrong.' },
    { source: 'report_button', reporterUserId: await userId('vendor3@creavent.test'), targetType: 'event', targetEventId: mega, reason: 'scam', details: 'Branded bags at 90% off: these are counterfeits.', createdAt: ago(6), status: 'actioned', actionTaken: 'event_hidden', resolvedById: adminUser.id, resolvedAt: ago(4), resolutionNote: 'The organizer page shows no stock from the brands listed.' },
    { source: 'support_email', reporterEmail: 'shopper@example.com', createdById: adminUser.id, targetType: 'event', targetEventId: mega, reason: 'fake_account', details: 'This seller was banned from another market group.', createdAt: ago(5), status: 'actioned', actionTaken: 'event_hidden', resolvedById: adminUser.id, resolvedAt: ago(4), resolutionNote: 'The organizer page shows no stock from the brands listed.' },
  ];
  await prisma.report.createMany({ data: reports });
  const resolved = await prisma.report.findMany({ where: { status: { not: 'open' } } });
  const suspendedRole = await prisma.userRole.findFirstOrThrow({ where: { user: { email: 'suspended@creavent.test' }, role: 'organizer' } });
  const vendorRole = await prisma.userRole.findFirstOrThrow({ where: { user: { email: 'vendor32@creavent.test' }, role: 'vendor' } });
  await prisma.auditLog.createMany({
    data: [
      ...resolved.map((r) => ({ actorUserId: adminUser.id, action: 'report.resolve', entityType: 'report', entityId: r.id, changes: { status: { from: 'open', to: r.status }, actionTaken: r.actionTaken }, reason: r.resolutionNote, createdAt: r.resolvedAt! })),
      { actorUserId: adminUser.id, action: 'event.hide', entityType: 'event', entityId: mega, changes: { moderationState: { from: 'visible', to: 'hidden' } }, reason: 'Listing promises branded goods at prices that suggest counterfeits', createdAt: ago(4) },
      { actorUserId: adminUser.id, action: 'user_role.suspend', entityType: 'user_role', entityId: suspendedRole.id, changes: { role: 'organizer', suspended: { from: false, to: true } }, reason: suspendedRole.suspensionReason, createdAt: ago(4) },
      { actorUserId: adminUser.id, action: 'user_role.suspend', entityType: 'user_role', entityId: vendorRole.id, changes: { role: 'vendor', suspended: { from: false, to: true } }, reason: vendorRole.suspensionReason, createdAt: ago(6) },
    ],
  });
}

// ─── Phase 6: pop-up events ──────────────────────────────────────────────────
// Vendors who host their own pop-ups (spec §4.7), one per host approval state,
// and pop-ups in every status. Each pop-up gets a demo cover, like other events.
//   vendor11@ Kape Kalinaw     approved (reviewed): announced this Sunday and
//                              in 2 weeks, completed last month, canceled
//   vendor19@ Denim Diaries    approved (earned): announced next weekend, with
//                              an open "Fake or misleading event" report
//   vendor17@ Hablon House     pending review, a complete draft
//   vendor23@ Sticker Sari-Sari rejected with a reason, a draft without dates
//   vendor22@ Bloom and Bark   revoked, its announced pop-up hidden
// vendor@ (Lola's Ukay) is not submitted, and sold at a completed market, so
// opening Pop-ups approves it through the earned route.
async function hostApproval(
  p: { userId: string; socialLinks: unknown },
  status: ApprovalStatus,
  extra: { source?: 'reviewed' | 'earned'; daysAgo?: number; reason?: string; revoked?: boolean } = {},
) {
  const daysAgo = extra.daysAgo ?? 3;
  const decided = status === 'approved' || status === 'rejected';
  await prisma.userRole.update({
    where: { userId_role: { userId: p.userId, role: 'vendor' } },
    data: {
      approvalStatus: status,
      approvalSource: status === 'approved' ? (extra.source ?? 'reviewed') : null,
      approvalSubmittedAt: status === 'not_submitted' || extra.source === 'earned' ? null : new Date(Date.now() - (daysAgo + 1) * day),
      rejectionReason: status === 'rejected' ? (extra.reason ?? null) : null,
      hostRevokedAt: extra.revoked ? new Date(Date.now() - daysAgo * day) : null,
      ...(decided ? { reviewedAt: new Date(Date.now() - daysAgo * day), reviewedLinks: (p.socialLinks ?? []) as string[] } : {}),
      ...(decided && extra.source !== 'earned' ? { reviewedById: adminUser.id } : {}),
    },
  });
}

async function popup(host: { id: string; userId: string }, slug: string, data: Omit<Prisma.EventUncheckedCreateInput, 'hostVendorProfileId' | 'eventTypeId' | 'slug'>) {
  const cover = covers[eventsSeeded++ % covers.length];
  const existing = await prisma.event.findUnique({ where: { slug } });
  if (existing?.coverFileId) return existing;
  const coverFileId = await demoFile('cover', 'event_cover', slug, cover, host.userId);
  // A pop-up from an earlier seed, made before covers, only gets its photo.
  if (existing) return prisma.event.update({ where: { id: existing.id }, data: { coverFileId } });
  const type = await prisma.eventType.findUniqueOrThrow({ where: { slug: 'pop-up' } });
  return prisma.event.create({ data: { ...data, slug, coverFileId, hostVendorProfileId: host.id, eventTypeId: type.id, applicationsOpen: false } });
}

const popupAnnounced = { status: 'announced' as const, announcedAt: new Date(Date.now() - 3 * day) };

await hostApproval(v.kape, 'approved', { daysAgo: 20 });
await popup(v.kape, 'kape-kalinaw-sunday-brew', {
  name: 'Kape Kalinaw Sunday Brew',
  description: 'Pour-over and cold brew from Mindanao beans, by the cup or by the bag. Come early: the Kitanglad beans go first.',
  ...popupAnnounced,
  startsAt: at(plus(saturday(), 1), '07:00'),
  endsAt: at(plus(saturday(), 1), '12:00'),
  ...venue('Tagpo Fair Grounds corner', 'San Pedro Street, Poblacion'),
});
await popup(v.kape, 'kape-kalinaw-at-kahoy-garden', {
  name: 'Kape Kalinaw at the Kahoy Garden',
  description: 'A weekend coffee stall in the garden, with tablea hot chocolate for the kids.',
  ...popupAnnounced,
  startsAt: at(saturday(2), '08:00'),
  endsAt: at(plus(saturday(2), 1), '14:00'),
  ...venue('Kahoy Garden', 'Ecoland Drive, Matina'),
});
await popup(v.kape, 'kape-kalinaw-october-brew', {
  name: 'Kape Kalinaw October Brew',
  description: 'Our October weekend stall at the Obrero corner.',
  status: 'completed',
  announcedAt: new Date(Date.now() - 40 * day),
  startsAt: at(saturday(-4), '07:00'),
  endsAt: at(saturday(-4), '12:00'),
  ...venue('Obrero corner', 'Quirino Avenue, Obrero'),
});
await popup(v.kape, 'kape-kalinaw-rainy-day-brew', {
  name: 'Kape Kalinaw Rainy Day Brew',
  description: 'A morning coffee stall by the river.',
  status: 'canceled',
  announcedAt: new Date(Date.now() - 6 * day),
  canceledAt: new Date(Date.now() - 1 * day),
  cancelReason: 'The riverside is closed for flood repairs. See you at our Sunday Brew instead!',
  startsAt: at(saturday(1), '07:00'),
  endsAt: at(saturday(1), '11:00'),
  ...venue('Riverside deck', 'Bolton Street, Poblacion'),
});

await hostApproval(v.denim, 'approved', { source: 'earned', daysAgo: 30 });
const denimPopup = await popup(v.denim, 'denim-diaries-rework-sale', {
  name: 'Denim Diaries Rework Sale',
  description: 'Two racks of reworked jeans and jackets, ₱250 to ₱900, at the café garden. Fitting corner available.',
  ...popupAnnounced,
  startsAt: at(saturday(1), '14:00'),
  endsAt: at(saturday(1), '20:00'),
  ...venue('Pandan Lane Café', 'Quirino Avenue, Obrero'),
});

await hostApproval(v.hablon, 'pending_review', { daysAgo: 1 });
await popup(v.hablon, 'hablon-house-weekend-sale', {
  name: 'Hablon House Weekend Sale',
  description: 'Hand-woven hablon scarves and runners, straight from the looms. GCash and cash.',
  startsAt: at(saturday(2), '10:00'),
  endsAt: at(plus(saturday(2), 1), '18:00'),
  ...venue('Lilom Park entrance', 'Palma Gil Street, Poblacion'),
});

await hostApproval(v.sticker, 'rejected', { daysAgo: 2, reason: 'Your Facebook page has no posts yet. Add a page that shows your products or a past stall, then resubmit.' });
await popup(v.sticker, 'sticker-sari-sari-pop-up', {
  name: 'Sticker Sari-Sari Pop-up',
  description: 'Vinyl stickers and pins, three for ₱100.',
});

await hostApproval(v.bloom, 'rejected', { daysAgo: 2, revoked: true, reason: "Two visitors reported the pop-up didn't take place at the address given." });
await popup(v.bloom, 'bloom-and-bark-garden-sale', {
  name: 'Bloom and Bark Garden Sale',
  description: 'Macramé hangers and potted plants.',
  ...popupAnnounced,
  startsAt: at(saturday(), '09:00'),
  endsAt: at(saturday(), '15:00'),
  ...venue('Lubi Plaza court', 'Buhangin Road'),
  moderationState: 'hidden',
  moderationReason: "Two visitors reported the pop-up didn't take place at the address given.",
  moderatedAt: new Date(Date.now() - 2 * day),
  moderatedById: adminUser.id,
});

if ((await prisma.report.count({ where: { targetEventId: denimPopup.id } })) === 0) {
  await prisma.report.create({
    data: {
      source: 'report_button',
      reporterUserId: vendor.id,
      targetType: 'event',
      targetEventId: denimPopup.id,
      reason: 'fake_or_misleading_event',
      details: 'Last week the same pop-up was listed at Pandan Lane Café, but nobody was there.',
      createdAt: new Date(Date.now() - day),
    },
  });
}

// A rival organizer who also sells: their vendor role must not show them
// Lanang Holiday Flea's prices (prototype F1). After the other vendors, so
// the demo avatars handed out in turn stay with the same vendors as before.
const tiangge = await seedVendor('organizer2@creavent.test', 'Tiangge Davao Owner', 'Tiangge Finds', 'tiangge-finds', [preloved.id]);
await prisma.vendorProfile.updateMany({
  where: { id: tiangge.id, description: null },
  data: { description: 'Preloved bags, hats and accessories from Davao tiangges.', products: 'Bags, hats, bracelets', city: 'Davao City' },
});

// ─── Prototype B3a: consumers, delivery addresses and venue pins ──────────
// (docs/event-shop/01-data-and-api.md §10). Pins are rounded to two decimals
// (about 1 km), so none points at a real house or venue. The barangay, its
// code and the Plus Code come from the lookup, as for any save.

function pinAt(latitude: number, longitude: number) {
  const found = barangayAt(latitude, longitude);
  if (!found) throw new Error(`The seed pin ${latitude}, ${longitude} is outside every Davao City barangay`);
  return { barangay: found.barangay, barangayPsgcCode: found.barangayPsgcCode, latitude, longitude, plusCode: plusCode(latitude, longitude) };
}

const consumer = await user('consumer@creavent.test', 'Rina Villanueva', { phone: '+639000000201' });
await user('consumer2@creavent.test', 'Marco Tan');
if ((await prisma.deliveryAddress.count({ where: { userId: consumer.id } })) === 0) {
  const rina = { userId: consumer.id, recipientName: 'Rina Villanueva', phone: '+639000000201', city: 'Davao City', pinSource: 'drag' as const, pinConfirmedAt: new Date() };
  await prisma.deliveryAddress.create({
    data: { ...rina, ...pinAt(7.06, 125.59), label: 'Home', addressLine: '12 Example St', landmark: 'Beside the green gate, near Purok 5 chapel', notes: 'Call when you are at the gate', isDefault: true },
  });
  await prisma.deliveryAddress.create({
    data: { ...rina, ...pinAt(7.1, 125.63), label: 'Office', addressLine: '3F Example Building, 8 Sample Ave', landmark: 'Across the blue bakery' },
  });
}

// Only events without a pin yet, so a pin an organizer moved stays.
const venuePins: [slug: string, latitude: number, longitude: number, landmark: string][] = [
  ['matina-night-flea', 7.06, 125.6, "Beside the event grounds' main gate"],
  ['lanang-holiday-flea', 7.1, 125.64, 'Behind the covered court, by the basketball ring'],
  ['bajada-christmas-flea', 7.09, 125.61, 'Gate facing J.P. Laurel Avenue'],
];
for (const [slug, latitude, longitude, landmark] of venuePins) {
  await prisma.event.updateMany({ where: { slug, latitude: null }, data: { ...pinAt(latitude, longitude), landmark } });
}

// ─── Products (prototype B2) ─────────────────────────────────────────────────
// docs/event-shop/01-data-and-api.md §10. Each catalog is made once. Lola's Ukay
// has 6 (Corduroy pants sold out today, set again on every run, Floral midi
// dress not listed, Knit cardigan deleted), Kalye Kicks 4, Habi Mindanao 5,
// Paper Bayani 3, and vendor33@ Kape Dabaw, who sells Food and drinks only,
// 3 that show "Buy at the booth". The demo seed (B7) adds Tahi-Tahi PH 3,
// Thrift Kingdom 2, Tanim Plant Co. 3 and Tiangge Finds 4, and a photo
// (prisma/seed-images/products) on every live product named with one.
async function catalog(
  vendorProfileId: string,
  categoryId: string,
  items: { name: string; price: number; description?: string; isActive?: boolean; deleted?: boolean; photo?: string }[],
) {
  if ((await prisma.product.count({ where: { vendorProfileId } })) === 0) {
    await prisma.product.createMany({
      data: items.map((p, sortOrder) => ({
        vendorProfileId,
        categoryId,
        name: p.name,
        price: p.price,
        description: p.description ?? null,
        isActive: p.isActive ?? true,
        deletedAt: p.deleted ? new Date() : null,
        sortOrder,
      })),
    });
  }
  // Also on a catalog seeded before photos. A product with any photo keeps it.
  const { userId } = await prisma.vendorProfile.findUniqueOrThrow({ where: { id: vendorProfileId } });
  for (const item of items.filter((p) => p.photo)) {
    const product = await prisma.product.findFirst({ where: { vendorProfileId, name: item.name, deletedAt: null, photos: { none: {} } } });
    if (!product) continue;
    const fileId = await demoFile('product', 'product_photo', product.id, photo(productPhotos, item.photo!), userId);
    if (fileId) await prisma.productPhoto.create({ data: { productId: product.id, fileId, sortOrder: 0 } });
  }
}

await catalog(profile.id, preloved.id, [
  { name: 'Denim jacket', price: 450, description: 'Light wash, size M. No stains or tears.', photo: 'denim-jacket' },
  { name: 'Vintage tote', price: 800, description: 'Canvas with leather handles, from the 90s.', photo: 'vintage-tote' },
  { name: 'Corduroy pants', price: 350, description: 'Brown, waist 30.', photo: 'corduroy-pants' },
  { name: 'Floral midi dress', price: 520, isActive: false, photo: 'floral-midi-dress' },
  { name: 'Knit cardigan', price: 380, deleted: true },
  { name: 'Linen button-down', price: 300, photo: 'linen-button-down' },
]);
await prisma.product.updateMany({ where: { vendorProfileId: profile.id, name: 'Corduroy pants' }, data: { soldOutUntil: at(fromToday(1), '00:00') } });
await catalog(kalye.id, preloved.id, [
  { name: 'Retro runners, size 8', price: 1800, photo: 'retro-runners' },
  { name: 'White court sneakers, size 7', price: 1500, description: 'Worn twice. Comes with the box.', photo: 'white-court-sneakers' },
  { name: 'High-top canvas, size 9', price: 950, photo: 'high-top-canvas' },
  { name: 'Trail shoes, size 10', price: 2200, photo: 'trail-shoes' },
]);
await catalog(habi.id, crafts, [
  { name: "T'nalak table runner", price: 1200, description: 'Abaca, 180 cm.' },
  { name: 'Woven coin purse', price: 250, photo: 'woven-coin-purse' },
  { name: 'Inabel throw', price: 2500, photo: 'inabel-throw' },
  { name: 'Banig placemats, set of 4', price: 600, photo: 'banig-placemats' },
  { name: 'Abaca tote', price: 900, photo: 'abaca-tote' },
]);
await catalog(paper.id, crafts, [
  { name: 'Hand-bound journal', price: 420, description: '120 pages, dot grid.', photo: 'hand-bound-journal' },
  { name: 'Letterpress cards, set of 5', price: 280, photo: 'letterpress-cards' },
  { name: 'Washi tape trio', price: 180, photo: 'washi-tape-trio' },
]);
const kape = await seedVendor('vendor33@creavent.test', 'Tess Morales', 'Kape Dabaw', 'kape-dabaw', [food], { description: 'Davao robusta, brewed at the booth.' });
await catalog(kape.id, food, [
  { name: 'Cold brew, 350 ml', price: 120, photo: 'cold-brew' },
  { name: 'Robusta beans, 250 g', price: 380, photo: 'robusta-beans' },
  { name: 'Cacao tablea, 200 g', price: 220, photo: 'cacao-tablea' },
]);
await catalog(tahi.id, crafts, [
  { name: 'Gumamela embroidered tote', price: 650, description: 'Hand-embroidered hibiscus on natural canvas. Fits a laptop.', photo: 'embroidered-tote' },
  { name: 'Philippine eagle hoop art, 8 in', price: 900, description: 'Hand-stitched on cotton in a wooden hoop, ready to hang.', photo: 'embroidery-hoop-art' },
  { name: 'Crochet coin purse', price: 180, description: 'Mustard cotton yarn with a wooden button.', photo: 'crochet-coin-purse' },
]);
await catalog(thrift.id, vintage, [
  { name: 'Vintage 35mm film camera', price: 4500, description: 'Fully manual. Shutter tested at every speed. Film not included.', photo: 'vintage-film-camera' },
  { name: 'Vinyl crate, 12 records', price: 3800, description: '70s to 90s pressings with their sleeves, in a wooden crate.', photo: 'vinyl-records' },
]);
await catalog(tanim.id, plants, [
  { name: 'Snake plant in clay pot', price: 350, description: 'About 40 cm tall. Low light, water every two weeks.', photo: 'snake-plant' },
  { name: 'Golden pothos, hanging basket', price: 280, description: 'Trailing vines in a woven basket with its hanger.', photo: 'golden-pothos' },
  { name: 'Succulent trio', price: 250, description: 'Three echeverias in white ceramic pots.', photo: 'succulent-trio' },
]);
await catalog(tiangge.id, preloved.id, [
  { name: 'Round rattan bag', price: 550, description: 'Handwoven, with a leather strap. Lightly used.', photo: 'rattan-bag' },
  { name: 'Tan leather tote', price: 1200, description: 'Preloved, soft leather, no scuffs on the corners.', photo: 'leather-handbag' },
  { name: 'Wooden bead bracelets, set of 4', price: 150, description: 'Stretch fit, one size.', photo: 'beaded-bracelets' },
  { name: 'Wide-brim straw hat', price: 320, description: 'With a cream ribbon. One size.', photo: 'sun-hat' },
]);

// ─── The live market (prototype B3b) ─────────────────────────────────────────
// docs/event-shop/01-data-and-api.md §10. Kalachuchi Weekday Market (an invented
// venue), organizer@, announced, from today to 6 days from now (7 days, the
// most events_schedule_check allows), 6 AM to 11:30 PM, with a venue pin.
// Reserved booths: Lola's Ukay K-01, Kalye Kicks K-02, Habi Mindanao K-03,
// Paper Bayani K-04, Kape Dabaw K-05 (food only, so its products show "Buy at
// the booth"), and (B7) Tahi-Tahi PH K-06, Thrift Kingdom K-07, Tanim Plant
// Co. K-08 and Tiangge Finds K-09. Its dates, status and the organizer's
// ordering switch are set again on every run, so a seed before a demo leaves
// it taking orders for 7 days. B4 adds ordering_enabled and orders_enabled_at.
const liveDays = { startsAt: at(fromToday(0), '06:00'), endsAt: at(fromToday(6), '23:30') };
await event('organizer@creavent.test', 'kalachuchi-weekday-market', {
  name: 'Kalachuchi Weekday Market',
  description: 'A week of preloved finds, woven goods and local coffee under one roof, from early morning until late.',
  ...liveDays,
  ...venue('Kalachuchi Covered Court', '14 Example Road'),
  ...pinAt(7.07, 125.61),
  landmark: "Beside the covered court's main gate",
  vendorContactInfo: contact,
  policyText: policy,
  ...announced,
  defaultSlotPrice: 500,
  categories: { create: [{ categoryId: preloved.id, maxVendors: null }, { categoryId: crafts, maxVendors: null }, { categoryId: food, maxVendors: 4 }] },
  paymentMethods: gcash,
  slots: { create: row('K', 12, 'Covered court', '2 × 2 m', 0) },
});
const kalachuchi = await prisma.event.update({
  where: { slug: 'kalachuchi-weekday-market' },
  data: { ...liveDays, status: 'announced', completedAt: null, orderingEnabled: true },
});
// Thrift Kingdom's and Tanim Plant Co.'s categories (B7), also on a market seeded before them.
await prisma.eventCategory.createMany({ data: [vintage, plants].map((categoryId) => ({ eventId: kalachuchi.id, categoryId })), skipDuplicates: true });
for (const [vendorProfileId, categoryId, label] of [
  [profile.id, preloved.id, 'K-01'],
  [kalye.id, preloved.id, 'K-02'],
  [habi.id, crafts, 'K-03'],
  [paper.id, crafts, 'K-04'],
  [kape.id, food, 'K-05'],
  [tahi.id, crafts, 'K-06'],
  [thrift.id, vintage, 'K-07'],
  [tanim.id, plants, 'K-08'],
  [tiangge.id, preloved.id, 'K-09'],
] as const) {
  await seedAssignment(vendorProfileId, categoryId, [label], 'reserved', 'kalachuchi-weekday-market');
}
// The B7 shops take orders too ("Take orders online" on), like the four in B4 below.
await prisma.vendorProfile.updateMany({ where: { id: { in: [tahi.id, thrift.id, tanim.id, tiangge.id] }, ordersEnabledAt: null }, data: { ordersEnabledAt: new Date() } });

// ─── Orders at the live market (prototype B4) ───────────────────────────────
// docs/event-shop/01-data-and-api.md §10. The live market above takes orders
// from 6 AM to 10:30 PM Manila (ORDER_CUTOFF_MINUTES 60). Lola's Ukay, Kalye
// Kicks, Habi Mindanao and Paper Bayani take orders there; Kape Dabaw doesn't
// (food, and "Take orders online" off), so its products show "Buy at the booth".
// consumer@ has orders in every state B4 and B5 build: placed, accepted, declined
// (out of stock, and "other" with a note), expired, canceled by the customer,
// by the vendor and by the system, paid (its delivery waiting for staff in
// /admin/deliveries, B6), and not paid in time. The placed and
// accepted ones end within minutes when the worker runs, so each run adds a
// fresh one of each when there is none.
const liveMarket = await prisma.event.findUniqueOrThrow({ where: { slug: 'kalachuchi-weekday-market' } });
await prisma.vendorProfile.updateMany({ where: { id: { in: [profile.id, kalye.id, habi.id, paper.id] }, ordersEnabledAt: null }, data: { ordersEnabledAt: new Date() } });

const fees = deliveryFeeConfig();
if (!fees.available) throw new Error(`The seed needs the delivery fee config: ${fees.reasons.join('; ')}`);
const feeConfig = fees.config;
const config = appConfig();
const addresses = await prisma.deliveryAddress.findMany({ where: { userId: consumer.id, deletedAt: null }, orderBy: { createdAt: 'asc' } });

// The drop-off and pickup as placing an order copies them (01 §9.2).
function dropoffSnapshot(address: (typeof addresses)[number]) {
  const pin = { latitude: Number(address.latitude), longitude: Number(address.longitude) };
  return {
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    addressLine: address.addressLine,
    landmark: address.landmark,
    barangay: address.barangay,
    city: address.city,
    ...pin,
    plusCode: address.plusCode,
    mapsUrl: googleMapsUrl(pin.latitude, pin.longitude),
    notes: address.notes,
  };
}
async function pickupFor(vendorProfileId: string) {
  const vendorRow = await prisma.vendorProfile.findUniqueOrThrow({ where: { id: vendorProfileId }, include: { user: true } });
  const assignment = await prisma.slotAssignment.findFirstOrThrow({ where: { eventId: liveMarket.id, vendorProfileId, status: 'reserved' }, include: { slots: { include: { slot: true } } } });
  const venuePin = { latitude: Number(liveMarket.latitude), longitude: Number(liveMarket.longitude) };
  return {
    assignment,
    snapshot: {
      shopName: vendorRow.shopName,
      vendorName: vendorRow.user.fullName,
      vendorPhone: vendorRow.user.phone,
      slotLabel: `${assignment.slots.map((s) => s.slot.label).join(', ')} (Covered court)`,
      eventName: liveMarket.name,
      venueName: liveMarket.venueName,
      addressLine: liveMarket.addressLine,
      barangay: liveMarket.barangay,
      city: liveMarket.city,
      province: liveMarket.province,
      landmark: liveMarket.landmark,
      plusCode: liveMarket.plusCode,
      ...venuePin,
      mapsUrl: googleMapsUrl(venuePin.latitude, venuePin.longitude),
      entryNotes: liveMarket.ingressInfo,
    },
  };
}

// An order as placing one stores it, with the fee and money worked out the
// same way (01 §5.8), in the given state, placed `minutesAgo`.
async function seedOrder(vendorProfileId: string, productNames: string[], state: Partial<Prisma.OrderUncheckedCreateInput> & { minutesAgo: number; office?: boolean }) {
  const { minutesAgo, office, ...data } = state;
  const { assignment, snapshot } = await pickupFor(vendorProfileId);
  const products = await prisma.product.findMany({ where: { vendorProfileId, name: { in: productNames }, deletedAt: null } });
  const address = addresses[office ? 1 : 0]!;
  const venuePin = { latitude: Number(liveMarket.latitude), longitude: Number(liveMarket.longitude) };
  const dropPin = { latitude: Number(address.latitude), longitude: Number(address.longitude) };
  const fee = computeDeliveryFee(venuePin, dropPin, feeConfig);
  if (!fee.inRange) throw new Error(`The seed address ${address.label} is too far from the live market`);
  const rate = new Prisma.Decimal(config.orderCommissionRate);
  const money = orderMoney(products.map((p) => ({ unitPrice: p.price, quantity: 1 })), fee.fee, rate);
  const placedAt = new Date(Date.now() - minutesAgo * 60_000);
  // An accepted order has its pay_by and its payment record (01 §2.7, §2.9), as accept makes them.
  const acceptedAt = data.acceptedAt ? new Date(data.acceptedAt) : null;
  const paymentStatus = ({ accepted: 'pending', paid: 'paid', payment_expired: 'expired', canceled: 'expired' } as Record<string, 'pending' | 'paid' | 'expired'>)[data.status ?? ''];
  const status = data.status ?? 'placed';
  const marketStatus = ({ placed: 'waiting', accepted: 'awaiting_payment', declined: 'unfulfilled', expired: 'unfulfilled', canceled: 'canceled', paid: 'paid', payment_expired: 'payment_expired', completed: 'completed', failed: 'failed' } as const)[status];
  const payBy = acceptedAt ? new Date(acceptedAt.getTime() + config.orderPayMinutes * 60_000) : null;
  const acceptBy = new Date(placedAt.getTime() + config.orderAcceptMinutes * 60_000);
  // One booth's market order (05 §4.1): what the booths share sits on it.
  const marketOrder = await prisma.marketOrder.create({
    data: {
      eventId: liveMarket.id,
      consumerUserId: consumer.id,
      status: marketStatus,
      deliveryFee: fee.fee,
      deliveryDistanceKm: fee.distanceKm,
      deliveryFeeBasis: 'formula',
      dropoffSnapshot: dropoffSnapshot(address),
      courierConsentAt: placedAt,
      placedAt,
      acceptBy,
      ...(acceptedAt ? { paymentOpenedAt: acceptedAt, payBy } : {}),
      paidAt: data.paidAt ?? null,
      canceledAt: data.canceledAt ?? null,
      canceledBy: data.canceledBy ?? null,
      cancelReason: data.cancelReason ?? null,
      paymentExpiredAt: data.paymentExpiredAt ?? null,
      unfulfilledAt: marketStatus === 'unfulfilled' ? (data.declinedAt ?? data.expiredAt ?? null) : null,
      ...(acceptedAt && paymentStatus
        ? { payment: { create: { amount: money.total, status: paymentStatus, ...(paymentStatus === 'paid' ? { paidAt: data.paidAt, method: 'paymaya' } : {}), ...(paymentStatus === 'expired' ? { expiredAt: data.paymentExpiredAt ?? data.canceledAt } : {}) } } }
        : {}),
      // A paid order's delivery waits for staff to book it in Maxim, as paying makes it (01 §3.2, B6).
      ...(status === 'paid'
        ? {
            deliveries: {
              create: {
                provider: 'staff_maxim',
                status: 'needs_staff',
                quoteAmount: fee.fee,
                events: { create: [{ kind: 'job', toStatus: 'pending', note: 'Created on payment' }, { kind: 'job', fromStatus: 'pending', toStatus: 'needs_staff' }] },
              },
            },
          }
        : {}),
    },
  });
  await prisma.order.create({
    data: {
      marketOrderId: marketOrder.id,
      eventId: liveMarket.id,
      slotAssignmentId: assignment.id,
      vendorProfileId,
      consumerUserId: consumer.id,
      subtotal: money.subtotal,
      commissionRate: rate,
      commissionAmount: money.commissionAmount,
      pickupSnapshot: snapshot,
      placedAt,
      acceptBy,
      ...data,
      items: { create: products.map((p, i) => ({ productId: p.id, nameSnapshot: p.name, unitPrice: p.price, quantity: 1, lineTotal: money.lines[i]! })) },
    },
  });
}

const minutes = (n: number) => new Date(Date.now() - n * 60_000);
if ((await prisma.order.count({ where: { eventId: liveMarket.id } })) === 0) {
  await seedOrder(habi.id, ["T'nalak table runner"], { minutesAgo: 240, status: 'declined', declinedAt: minutes(238), declineReason: 'out_of_stock' });
  await seedOrder(paper.id, ['Hand-bound journal', 'Washi tape trio'], {
    minutesAgo: 220,
    office: true,
    status: 'declined',
    declinedAt: minutes(217),
    declineReason: 'other',
    declineNote: 'Only the dot grid journal is left. Order it again if that works for you.',
  });
  await seedOrder(habi.id, ['Woven coin purse'], { minutesAgo: 200, status: 'expired', expiredAt: minutes(195) });
  await seedOrder(profile.id, ['Vintage tote'], { minutesAgo: 180, status: 'canceled', canceledAt: minutes(178), canceledBy: 'consumer' });
  await seedOrder(paper.id, ['Letterpress cards, set of 5'], { minutesAgo: 160, status: 'canceled', acceptedAt: minutes(158), canceledAt: minutes(155), canceledBy: 'vendor', cancelReason: 'Accepted by mistake' });
  await seedOrder(habi.id, ['Abaca tote'], { minutesAgo: 140, office: true, status: 'canceled', canceledAt: minutes(139), canceledBy: 'system', cancelReason: 'The vendor is unavailable' });
}
// B5's states, added once to a database seeded before payments existed.
if ((await prisma.order.count({ where: { eventId: liveMarket.id, status: { in: ['paid', 'payment_expired'] } } })) === 0) {
  await seedOrder(profile.id, ['Vintage tote'], { minutesAgo: 120, status: 'paid', acceptedAt: minutes(118), paidAt: minutes(112) });
  await seedOrder(kalye.id, ['High-top canvas, size 9'], { minutesAgo: 100, status: 'payment_expired', acceptedAt: minutes(98), paymentExpiredAt: minutes(86) });
}
const live = (status: 'placed' | 'accepted') => prisma.order.count({ where: { eventId: liveMarket.id, consumerUserId: consumer.id, status } });
if ((await live('placed')) === 0) await seedOrder(profile.id, ['Denim jacket', 'Linen button-down'], { minutesAgo: 1 });
if ((await live('accepted')) === 0) await seedOrder(kalye.id, ['High-top canvas, size 9'], { minutesAgo: 3, office: true, status: 'accepted', acceptedAt: minutes(2) });

// One basket across three booths (05 §10): two accepted, one declined, so payment is open for the two. Added once.
async function seedBasket() {
  const address = addresses[0]!;
  const venuePin = { latitude: Number(liveMarket.latitude), longitude: Number(liveMarket.longitude) };
  const fee = computeDeliveryFee(venuePin, { latitude: Number(address.latitude), longitude: Number(address.longitude) }, feeConfig);
  if (!fee.inRange) throw new Error(`The seed address ${address.label} is too far from the live market`);
  const rate = new Prisma.Decimal(config.orderCommissionRate);
  const placedAt = minutes(2);
  const acceptBy = new Date(placedAt.getTime() + config.orderAcceptMinutes * 60_000);
  const answeredAt = minutes(1);
  const booths = [
    { vendorProfileId: profile.id, names: ['Denim jacket'], status: 'accepted' as const },
    { vendorProfileId: paper.id, names: ['Hand-bound journal'], status: 'accepted' as const },
    { vendorProfileId: habi.id, names: ['Woven coin purse'], status: 'declined' as const },
  ];
  const lines = await Promise.all(
    booths.map(async (b) => {
      const products = await prisma.product.findMany({ where: { vendorProfileId: b.vendorProfileId, name: { in: b.names }, deletedAt: null } });
      return { ...b, products, money: orderMoney(products.map((p) => ({ unitPrice: p.price, quantity: 1 })), fee.fee, rate), pickup: await pickupFor(b.vendorProfileId) };
    }),
  );
  const accepted = lines.filter((l) => l.status === 'accepted').reduce((a, l) => a.add(l.money.subtotal), new Prisma.Decimal(0));
  const marketOrder = await prisma.marketOrder.create({
    data: {
      eventId: liveMarket.id,
      consumerUserId: consumer.id,
      status: 'awaiting_payment',
      deliveryFee: fee.fee,
      deliveryDistanceKm: fee.distanceKm,
      deliveryFeeBasis: 'formula',
      dropoffSnapshot: dropoffSnapshot(address),
      courierConsentAt: placedAt,
      placedAt,
      acceptBy,
      paymentOpenedAt: answeredAt,
      payBy: new Date(answeredAt.getTime() + config.orderPayMinutes * 60_000),
      payment: { create: { amount: accepted.add(fee.fee), status: 'pending' } },
    },
  });
  for (const l of lines) {
    await prisma.order.create({
      data: {
        marketOrderId: marketOrder.id,
        eventId: liveMarket.id,
        slotAssignmentId: l.pickup.assignment.id,
        vendorProfileId: l.vendorProfileId,
        consumerUserId: consumer.id,
        subtotal: l.money.subtotal,
        commissionRate: rate,
        commissionAmount: l.money.commissionAmount,
        pickupSnapshot: l.pickup.snapshot,
        placedAt,
        acceptBy,
        status: l.status,
        ...(l.status === 'accepted' ? { acceptedAt: answeredAt } : { declinedAt: answeredAt, declineReason: 'out_of_stock' as const }),
        items: { create: l.products.map((p, i) => ({ productId: p.id, nameSnapshot: p.name, unitPrice: p.price, quantity: 1, lineTotal: l.money.lines[i]! })) },
      },
    });
  }
}
const markets = await prisma.marketOrder.findMany({ where: { eventId: liveMarket.id }, select: { _count: { select: { orders: true } } } });
if (!markets.some((m) => m._count.orders > 1)) await seedBasket();

await prisma.$disconnect();
console.log(
  'Seeded. Accounts use SEED_PASSWORD: admin@, vendor@ to vendor33@, organizer@ to organizer6@, pending@ to pending4@, rejected@, rejected2@, later@, suspended@, consumer@, consumer2@creavent.test',
);
