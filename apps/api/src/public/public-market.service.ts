import { Injectable, NotFoundException } from '@nestjs/common';
import type { PublicMarketResponse } from '@creavent/shared';
import { sortedSlots } from '../applications/slot-status.js';
import { appConfig } from '../config.js';
import { FilesService } from '../files/files.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hasMarketPage } from './public-pages.service.js';
import { tags } from './tags.js';

const marketInclude = {
  eventType: true,
  assignments: {
    where: { status: 'reserved' as const },
    include: {
      slots: { include: { slot: true } },
      application: { include: { categories: { include: { category: true } } } },
      vendorProfile: {
        include: {
          user: { include: { avatarFile: true, roles: { where: { role: 'vendor' as const } } } },
          catalog: {
            where: { isActive: true, deletedAt: null },
            include: { category: true, photos: { include: { file: true }, orderBy: { sortOrder: 'asc' as const } } },
            orderBy: { sortOrder: 'asc' as const },
          },
        },
      },
    },
  },
} satisfies Prisma.EventInclude;

// The market's online page (docs/event-shop/01-data-and-api.md §5.2, 02 P3):
// the vendors with a reserved slot and their listed products. Cached by the
// web app under the event's tags, which product changes refresh (01 §5.1).
// Each counter stops here for the day (01 §5.2): the per-address limit can be dodged by calling the API directly,
// so this bounds what one caller can add. Far above a Davao market's real day; a count at its cap reads as suspect.
export const VIEW_CAPS = { visits: 5_000, productViews: 1_000 };

@Injectable()
export class PublicMarketService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  async market(slug: string): Promise<PublicMarketResponse> {
    const event = await this.prisma.event.findUnique({ where: { slug }, include: marketInclude });
    if (!event || !marketShown(event)) throw new NotFoundException('Market not found');
    const excluded = appConfig().orderExcludedCategorySlugs;
    const vendors = event.assignments
      // A suspended or deleted vendor's booth leaves the page (02 P3). The
      // same rule as sellingOnline (public-pages.service.ts): their page is up.
      .filter((a) => {
        const role = a.vendorProfile.user.roles[0];
        return a.vendorProfile.slug !== null && a.vendorProfile.user.deletedAt === null && role !== undefined && role.suspendedAt === null;
      })
      .map((a) => ({ a, slots: sortedSlots(a.slots) }))
      // Slot list order, like the accepted-vendor list (public-pages.service.ts).
      .map(({ a, slots }) => ({ order: slots[0]?.slot.sortOrder ?? 0, slotLabel: slots.map((s) => s.slot.label).join(', '), a }))
      .sort((x, y) => x.order - y.order || x.slotLabel.localeCompare(y.slotLabel))
      .map(({ a, slotLabel }) => ({
        vendorProfileId: a.vendorProfileId,
        shopName: a.vendorProfile.shopName,
        slug: a.vendorProfile.slug!,
        avatarUrl: a.vendorProfile.user.avatarFile ? this.files.url(a.vendorProfile.user.avatarFile.storageKey) : null,
        slotLabel,
        categories: a.application.categories.sort((x, y) => x.category.sortOrder - y.category.sortOrder).map((c) => c.category.name),
        products: a.vendorProfile.catalog.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          price: Number(p.price),
          currency: p.currency,
          categoryName: p.category.name,
          photoUrls: p.photos.map((ph) => this.files.url(ph.file.storageKey)),
          soldOutUntil: p.soldOutUntil?.toISOString() ?? null,
          orderableCategory: !excluded.includes(p.category.slug),
        })),
      }));
    return {
      tags: tags.forEvent(event),
      market: { eventId: event.id, slug: event.slug, name: event.name, status: event.status, vendors },
    };
  }

  // H1's view counter (01 §2.14, §5.2): one more on today's count, in Manila days, for a market page that is
  // shown, or for a product listed on it, up to the day's cap. Stores no user, session or address.
  async countView(slug: string, productId: string | null) {
    const event = await this.prisma.event.findUnique({ where: { slug }, include: { eventType: true } });
    if (!event || !marketShown(event)) throw new NotFoundException('Market not found');
    if (productId) {
      const listed = await this.prisma.product.count({
        where: {
          id: productId,
          isActive: true,
          deletedAt: null,
          // The booths market() shows: reserved here, with a page, an account and a vendor role not suspended.
          vendorProfile: {
            slug: { not: null },
            assignments: { some: { eventId: event.id, status: 'reserved' } },
            user: { deletedAt: null, roles: { some: { role: 'vendor', suspendedAt: null } } },
          },
        },
      });
      if (!listed) throw new NotFoundException('Product not found');
    }
    const day = Prisma.sql`(now() AT TIME ZONE 'Asia/Manila')::date`;
    await (productId
      ? this.prisma.$executeRaw`
          INSERT INTO market_view_counts (id, day, event_id, product_id, count) VALUES (gen_random_uuid(), ${day}, ${event.id}::uuid, ${productId}::uuid, 1)
          ON CONFLICT (event_id, product_id, day) WHERE product_id IS NOT NULL DO UPDATE SET count = market_view_counts.count + 1
          WHERE market_view_counts.count < ${VIEW_CAPS.productViews}`
      : this.prisma.$executeRaw`
          INSERT INTO market_view_counts (id, day, event_id, count) VALUES (gen_random_uuid(), ${day}, ${event.id}::uuid, 1)
          ON CONFLICT (event_id, day) WHERE product_id IS NULL DO UPDATE SET count = market_view_counts.count + 1
          WHERE market_view_counts.count < ${VIEW_CAPS.visits}`);
  }
}

// Flea markets and bazaars that are announced or completed, and visible.
function marketShown<E extends Prisma.EventGetPayload<{ include: { eventType: true } }>>(e: E): e is E & { status: 'announced' | 'completed' } {
  return hasMarketPage(e) && e.moderationState === 'visible' && (e.status === 'announced' || e.status === 'completed');
}
