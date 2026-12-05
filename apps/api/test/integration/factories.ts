import type {
  ApprovalStatus,
  PrismaClient,
  RoleType,
} from '../../src/generated/prisma/client.js';

import { hashPassword } from 'better-auth/crypto';

// The password every factory user has, for signInAs().
export const TEST_PASSWORD = 'test-password-123';

let counter = 0;
let passwordHash: string | undefined;

// A verified user with no roles. Pass overrides for anything else.
export async function createUser(
  prisma: PrismaClient,
  overrides: Partial<{
    email: string;
    fullName: string;
    emailVerified: boolean;
    isAdmin: boolean;
    phone: string | null;
  }> = {},
) {
  counter += 1;
  passwordHash ??= await hashPassword(TEST_PASSWORD);
  const user = await prisma.user.create({
    data: {
      email: `user${counter}@example.com`,
      fullName: `Test User ${counter}`,
      emailVerified: true,
      ageConfirmedAt: new Date(),
      ...overrides,
    },
  });
  // A password, so tests can sign in as this user with signInAs().
  await prisma.account.create({
    data: { userId: user.id, providerId: 'credential', accountId: user.id, password: passwordHash },
  });
  // Current agreements, so the user isn't sent to /account/legal.
  await prisma.legalAcceptance.createMany({
    data: [
      { userId: user.id, document: 'terms', version: '2026-12-05' },
      { userId: user.id, document: 'privacy', version: '2026-12-05' },
    ],
  });
  return user;
}

export async function addRole(
  prisma: PrismaClient,
  userId: string,
  role: RoleType,
  overrides: Partial<{
    approvalStatus: ApprovalStatus;
    onboardingStep: number;
    suspendedAt: Date;
  }> = {},
) {
  return prisma.userRole.create({
    data: {
      userId,
      role,
      approvalStatus: 'not_submitted',
      ...overrides,
    },
  });
}

// An organizer who finished onboarding: role, organizer page, and a mobile
// number. Approved unless told otherwise.
export async function createOrganizer(
  prisma: PrismaClient,
  overrides: Partial<{ approvalStatus: ApprovalStatus; suspendedAt: Date; displayName: string }> = {},
) {
  const user = await createUser(prisma, { phone: '+639000000001' });
  await addRole(prisma, user.id, 'organizer', {
    approvalStatus: overrides.approvalStatus ?? 'approved',
    onboardingStep: 4,
    ...(overrides.suspendedAt ? { suspendedAt: overrides.suspendedAt } : {}),
  });
  const profile = await prisma.organizerProfile.create({
    data: { userId: user.id, displayName: overrides.displayName ?? 'Balik-Gamit Davao', slug: `org-${user.id.slice(0, 8)}` },
  });
  return { user, profile };
}

// A vendor who finished onboarding.
export async function createVendor(prisma: PrismaClient, categoryIds: string[] = []) {
  const user = await createUser(prisma, { phone: '+639000000002' });
  await addRole(prisma, user.id, 'vendor', { onboardingStep: 4 });
  const profile = await prisma.vendorProfile.create({
    data: { userId: user.id, shopName: "Lola's Ukay", slug: `shop-${user.id.slice(0, 8)}` },
  });
  if (categoryIds.length) {
    await prisma.vendorProfileCategory.createMany({ data: categoryIds.map((categoryId) => ({ vendorProfileId: profile.id, categoryId })) });
  }
  return { user, profile };
}

// A live delivery address in Matina Crossing, Davao City, as a save through
// the API stores it. A deleted one has its personal fields cleared, as the
// delete does, unless `clear: false`.
export async function createAddress(
  prisma: PrismaClient,
  userId: string,
  overrides: Partial<{
    isDefault: boolean;
    createdAt: Date;
    deletedAt: Date;
    pinSource: 'gps' | 'search' | 'drag';
    gpsAccuracyM: number;
    latitude: number;
    landmark: string | null;
    clear: boolean;
  }> = {},
) {
  const { clear = true, ...rest } = overrides;
  const personal = {
    label: 'Home',
    recipientName: 'Rina Villanueva',
    phone: '+639000000002',
    addressLine: '12 Example St',
    landmark: 'Beside the green gate',
    barangay: 'Matina Crossing',
    barangayPsgcCode: '1130700075',
    city: 'Davao City',
    latitude: 7.06,
    longitude: 125.59,
    plusCode: '6QV73H6R+22',
  };
  const cleared = rest.deletedAt && clear ? Object.fromEntries(Object.keys(personal).map((k) => [k, null])) : {};
  return prisma.deliveryAddress.create({
    data: { userId, ...personal, pinSource: 'drag', pinConfirmedAt: new Date(), ...cleared, ...rest },
  });
}

// A listed product in the vendor's catalog, after their other products.
export async function createProduct(
  prisma: PrismaClient,
  vendorProfileId: string,
  overrides: Partial<{ name: string; price: number; categorySlug: string; isActive: boolean; soldOutUntil: Date | null; deletedAt: Date | null; photoFileIds: string[] }> = {},
) {
  const category = await prisma.category.findFirstOrThrow({ where: { slug: overrides.categorySlug ?? 'preloved-clothing' } });
  const last = await prisma.product.aggregate({ where: { vendorProfileId }, _max: { sortOrder: true } });
  return prisma.product.create({
    data: {
      vendorProfileId,
      name: overrides.name ?? 'Denim jacket',
      price: overrides.price ?? 450,
      categoryId: category.id,
      isActive: overrides.isActive ?? true,
      soldOutUntil: overrides.soldOutUntil ?? null,
      deletedAt: overrides.deletedAt ?? null,
      sortOrder: (last._max.sortOrder ?? -1) + 1,
      photos: { create: (overrides.photoFileIds ?? []).map((fileId, sortOrder) => ({ fileId, sortOrder })) },
    },
  });
}
