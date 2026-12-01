import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  rowLabels,
  type publicFloorPlanSchema,
  type setAsideSchema,
  type slotRowSchema,
  type slotSchema,
  type slotSettingsSchema,
} from '@creavent/shared';
import type { z } from 'zod';
import { writeAuditLog } from '../audit/audit-log.js';
import { assertAttachable, retireFiles } from '../files/files.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { assertStillReady } from './event-status.js';
import { assertNotOnOtherEvent, OrganizerEventsService, ownEvent } from './organizer-events.service.js';
import { PublicRefreshService } from '../public/public-refresh.service.js';
import { tags } from '../public/tags.js';

type SlotFields = z.output<typeof slotSchema>;

// The Slots and Public floor plan tabs (spec §3.4). Slots are a plain list.
// Deleting or renaming an assigned or reserved slot is refused (data model §6.5).
@Injectable()
export class EventSlotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: OrganizerEventsService,
    private readonly refresh: PublicRefreshService,
  ) {}

  async add(userId: string, eventId: string, input: SlotFields) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      await assertLabelsFree(tx, event.id, [input.label]);
      await tx.slot.create({ data: { ...input, eventId: event.id, sortOrder: await nextSortOrder(tx, event.id) } });
    });
    return this.events.setup(userId, eventId);
  }

  async addRow(userId: string, eventId: string, input: z.output<typeof slotRowSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      const labels = rowLabels(input);
      await assertLabelsFree(tx, event.id, labels);
      const start = await nextSortOrder(tx, event.id);
      await tx.slot.createMany({
        data: labels.map((label, i) => ({
          eventId: event.id,
          label,
          section: input.section,
          sizeLabel: input.sizeLabel,
          price: input.price,
          sortOrder: start + i,
        })),
      });
    });
    return this.events.setup(userId, eventId);
  }

  async update(userId: string, eventId: string, slotId: string, input: SlotFields) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      const slot = await ownSlot(tx, event.id, slotId);
      if (slot.label.toLowerCase() !== input.label.toLowerCase()) {
        await assertNoVendor(tx, slot);
        await assertLabelsFree(tx, event.id, [input.label]);
      }
      await tx.slot.update({ where: { id: slot.id }, data: input });
    });
    return this.events.setup(userId, eventId);
  }

  async remove(userId: string, eventId: string, slotId: string) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      const slot = await ownSlot(tx, event.id, slotId);
      await assertNoVendor(tx, slot);
      await tx.slot.update({ where: { id: slot.id }, data: { deletedAt: new Date() } });
      await assertStillReady(tx, event.id);
    });
    return this.events.setup(userId, eventId);
  }

  async settings(userId: string, eventId: string, input: z.output<typeof slotSettingsSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      if (input.vendorFloorPlanFileId && input.vendorFloorPlanFileId !== event.vendorFloorPlanFileId) {
        await assertAttachable(tx, input.vendorFloorPlanFileId, userId, 'vendor_floor_plan');
        await assertNotOnOtherEvent(tx, input.vendorFloorPlanFileId, event.id);
      }
      await retireFiles(tx, [event.vendorFloorPlanFileId], [input.vendorFloorPlanFileId]);
      await tx.event.update({
        where: { id: event.id },
        data: {
          slotMode: input.mode,
          defaultSlotPrice: input.defaultPrice,
          vendorFloorPlanFileId: input.vendorFloorPlanFileId,
          maxSlotsPerVendor: input.maxSlotsPerVendor,
          slotPriceVisibility: input.priceVisibility,
        },
      });
    });
    return this.events.setup(userId, eventId);
  }

  // Keep a slot for the organizer's own booth, a sponsor, or another
  // arrangement, or open it again (decision P1). Not while it has a vendor.
  async setAside(userId: string, eventId: string, slotId: string, input: z.output<typeof setAsideSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      const slot = await ownSlot(tx, event.id, slotId);
      if (input.setAside) await assertNoVendor(tx, slot);
      const data = input.setAside ? { setAsideAt: slot.setAsideAt ?? new Date(), setAsideNote: input.note } : { setAsideAt: null, setAsideNote: null };
      await tx.slot.update({ where: { id: slot.id }, data });
      await writeAuditLog(tx, {
        actorUserId: userId,
        action: input.setAside ? 'slot.set_aside' : 'slot.open',
        entityType: 'slot',
        entityId: slot.id,
        changes: { setAside: { from: slot.setAsideAt !== null, to: input.setAside } },
        reason: input.setAside ? input.note : null,
      });
    });
    return this.events.setup(userId, eventId);
  }

  async publicFloorPlan(userId: string, eventId: string, input: z.output<typeof publicFloorPlanSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const event = await ownEvent(tx, userId, eventId);
      if (input.fileId && input.fileId !== event.publicFloorPlanFileId) {
        await assertAttachable(tx, input.fileId, userId, 'public_floor_plan');
        await assertNotOnOtherEvent(tx, input.fileId, event.id);
      }
      await retireFiles(tx, [event.publicFloorPlanFileId], [input.fileId]);
      await tx.event.update({ where: { id: event.id }, data: { publicFloorPlanFileId: input.fileId } });
    });
    void this.refresh.refresh([tags.event(eventId)]);
    return this.events.setup(userId, eventId);
  }
}

// An assigned or reserved slot can't be deleted or renamed (data model §6.5).
async function assertNoVendor(tx: Tx, slot: { id: string; label: string }) {
  const active = await tx.slotAssignmentSlot.findFirst({ where: { slotId: slot.id, active: true } });
  if (active) throw new ConflictException(`${slot.label} has a vendor. Remove the vendor from it first.`);
}

async function ownSlot(tx: Tx, eventId: string, slotId: string) {
  const slot = await tx.slot.findFirst({ where: { id: slotId, eventId, deletedAt: null } });
  if (!slot) throw new NotFoundException('Slot not found');
  return slot;
}

// Labels are unique in the event among slots that aren't removed, ignoring
// case. One taken label stops the whole row.
async function assertLabelsFree(tx: Tx, eventId: string, labels: string[]) {
  const taken = await tx.slot.findFirst({
    where: { eventId, deletedAt: null, OR: labels.map((label) => ({ label: { equals: label, mode: 'insensitive' as const } })) },
  });
  if (taken) throw new ConflictException(`${taken.label} is already in your slot list`);
}

async function nextSortOrder(tx: Tx, eventId: string) {
  const last = await tx.slot.aggregate({ where: { eventId }, _max: { sortOrder: true } });
  return (last._max.sortOrder ?? -1) + 1;
}
