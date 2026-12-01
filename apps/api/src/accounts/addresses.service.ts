import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MAX_ADDRESSES, type Address, type addressInputSchema, type pinSchema } from '@creavent/shared';
import type { z } from 'zod';
import { appConfig } from '../config.js';
import type { DeliveryAddress } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { locatePin } from './address-location.js';

type Input = z.output<typeof addressInputSchema>;

// Everything on an address that says who or where someone is. A delete clears
// it at once and keeps the row (docs/event-shop/00-overview.md §4, retention).
const CLEARED_ON_DELETE = {
  label: null,
  recipientName: null,
  phone: null,
  addressLine: null,
  landmark: null,
  barangay: null,
  barangayPsgcCode: null,
  city: null,
  latitude: null,
  longitude: null,
  plusCode: null,
  gpsAccuracyM: null,
  googlePlaceId: null,
  notes: null,
};

// A signed-in user's delivery addresses (docs/event-shop/01-data-and-api.md §5.3).
// Any signed-in user may have them: a consumer is a user with no new role.
@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.deliveryAddress.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return { addresses: rows.map(toAddress) };
  }

  locate(pin: z.output<typeof pinSchema>) {
    return locatePin(pin, appConfig().deliveryAreaCities);
  }

  async create(userId: string, input: Input) {
    const location = this.locate(input);
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const count = await tx.deliveryAddress.count({ where: { userId, deletedAt: null } });
      if (count >= MAX_ADDRESSES) throw new ConflictException(`You can keep up to ${MAX_ADDRESSES} addresses. Delete one first.`);
      // The first address becomes the default (02 P4).
      const row = await tx.deliveryAddress.create({ data: { userId, ...fields(input, location), isDefault: count === 0 } });
      return toAddress(row);
    });
  }

  async update(userId: string, id: string, input: Input) {
    const location = this.locate(input);
    return this.prisma.$transaction(async (tx) => {
      // After a delete that runs at the same time, the address is Not found.
      await lockUser(tx, userId);
      await own(tx, userId, id);
      return toAddress(await tx.deliveryAddress.update({ where: { id }, data: fields(input, location) }));
    });
  }

  async makeDefault(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      await own(tx, userId, id);
      // Cleared first: the partial unique index allows one default at a time.
      await tx.deliveryAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      await tx.deliveryAddress.update({ where: { id }, data: { isDefault: true } });
    });
    return this.list(userId);
  }

  async remove(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const address = await own(tx, userId, id);
      await tx.deliveryAddress.update({ where: { id }, data: { ...CLEARED_ON_DELETE, isDefault: false, deletedAt: new Date() } });
      if (!address.isDefault) return;
      // The newest one left becomes the default (02 P4, proposed).
      const next = await tx.deliveryAddress.findFirst({ where: { userId, deletedAt: null }, orderBy: { createdAt: 'desc' } });
      if (next) await tx.deliveryAddress.update({ where: { id: next.id }, data: { isDefault: true } });
    });
  }
}

// One address change per user at a time, so the count and the one default
// hold when two requests arrive together.
async function lockUser(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
}

// The caller's live address, or Not found, so ids can't be probed (01 §5.0).
async function own(tx: Tx, userId: string, id: string) {
  const address = await tx.deliveryAddress.findFirst({ where: { id, userId, deletedAt: null } });
  if (!address) throw new NotFoundException('Address not found');
  return address;
}

// The barangay, its code, the city and the Plus Code always come from the pin.
function fields(input: Input, location: ReturnType<typeof locatePin>) {
  return {
    label: input.label,
    recipientName: input.recipientName,
    phone: input.phone,
    addressLine: input.addressLine,
    landmark: input.landmark,
    ...location,
    latitude: input.latitude,
    longitude: input.longitude,
    pinSource: input.pinSource,
    gpsAccuracyM: input.gpsAccuracyM,
    pinConfirmedAt: new Date(),
    googlePlaceId: input.googlePlaceId,
    notes: input.notes,
  };
}

// Live rows always have these fields: the personal fields check guarantees it.
function toAddress(row: DeliveryAddress): Address {
  return {
    id: row.id,
    label: row.label,
    recipientName: row.recipientName!,
    phone: row.phone!,
    addressLine: row.addressLine!,
    landmark: row.landmark!,
    barangay: row.barangay!,
    barangayPsgcCode: row.barangayPsgcCode!,
    city: row.city!,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    plusCode: row.plusCode!,
    pinSource: row.pinSource,
    gpsAccuracyM: row.gpsAccuracyM,
    pinConfirmedAt: row.pinConfirmedAt.toISOString(),
    googlePlaceId: row.googlePlaceId,
    notes: row.notes,
    isDefault: row.isDefault,
  };
}
