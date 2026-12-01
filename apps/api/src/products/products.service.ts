import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { endOfManilaDay, MAX_PRODUCTS, productInputSchema, type NotOrderableReason, type SoldOutResponse, type VendorProduct, type VendorProducts } from '@creavent/shared';
import type { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { lockVendor } from '../approvals/approval-status.js';
import { vendorProfile } from '../applications/vendor-profile.js';
import { appConfig } from '../config.js';
import { assertAttachable, FilesService, retireFiles } from '../files/files.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { PublicRefreshService } from '../public/public-refresh.service.js';
import { tags } from '../public/tags.js';

type Input = z.output<typeof productInputSchema>;

const productInclude = { category: true, photos: { include: { file: true }, orderBy: { sortOrder: 'asc' } } } satisfies Prisma.ProductInclude;
type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

const live = { deletedAt: null };

// The vendor's product catalog (docs/event-shop/01-data-and-api.md §5.1, 02 P2).
// Reads work for a suspended vendor; changes need the role in good standing.
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly refresh: PublicRefreshService,
  ) {}

  async list(userId: string): Promise<VendorProducts> {
    const vendor = await vendorProfile(this.prisma, userId, { read: true });
    const [role, categories, products] = await Promise.all([
      this.prisma.userRole.findUniqueOrThrow({ where: { userId_role: { userId, role: 'vendor' } } }),
      this.prisma.category.findMany({ where: { isActive: true, vendors: { some: { vendorProfileId: vendor.id } } }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.product.findMany({ where: { vendorProfileId: vendor.id, ...live }, include: productInclude, orderBy: { sortOrder: 'asc' } }),
    ]);
    const excluded = appConfig().orderExcludedCategorySlugs;
    return {
      products: products.map((p) => this.toVendorProduct(p)),
      categories: categories.map((c) => ({ id: c.id, name: c.name, buyAtBooth: excluded.includes(c.slug) })),
      suspended: role.suspendedAt !== null,
      ordersEnabledAt: vendor.ordersEnabledAt?.toISOString() ?? null,
    };
  }

  async create(userId: string, input: Input) {
    const { vendorProfileId, id } = await this.prisma.$transaction(async (tx) => {
      const vendor = await this.lock(tx, userId);
      const count = await tx.product.count({ where: { vendorProfileId: vendor.id, ...live } });
      if (count >= MAX_PRODUCTS) throw new BadRequestException(`You have ${MAX_PRODUCTS} products. Delete one to add another.`);
      await this.assertUsable(tx, vendor.id, userId, input);
      const last = await tx.product.aggregate({ where: { vendorProfileId: vendor.id }, _max: { sortOrder: true } });
      const product = await tx.product.create({
        data: {
          vendorProfileId: vendor.id,
          name: input.name,
          description: input.description,
          price: input.price,
          categoryId: input.categoryId,
          isActive: input.isActive,
          sortOrder: (last._max.sortOrder ?? -1) + 1,
          photos: { create: input.photoFileIds.map((fileId, sortOrder) => ({ fileId, sortOrder })) },
        },
      });
      return { vendorProfileId: vendor.id, id: product.id };
    });
    await this.refreshPages(vendorProfileId);
    return this.one(id);
  }

  async update(userId: string, id: string, input: Input) {
    const vendorProfileId = await this.prisma.$transaction(async (tx) => {
      const vendor = await this.lock(tx, userId);
      const product = await this.own(tx, vendor.id, id);
      await this.assertUsable(tx, vendor.id, userId, input, product);
      const before = await tx.productPhoto.findMany({ where: { productId: id }, select: { fileId: true } });
      await retireFiles(tx, before.map((p) => p.fileId), input.photoFileIds);
      await tx.productPhoto.deleteMany({ where: { productId: id } });
      await tx.product.update({
        where: { id: product.id },
        data: {
          name: input.name,
          description: input.description,
          price: input.price,
          categoryId: input.categoryId,
          isActive: input.isActive,
          photos: { create: input.photoFileIds.map((fileId, sortOrder) => ({ fileId, sortOrder })) },
        },
      });
      return vendor.id;
    });
    await this.refreshPages(vendorProfileId);
    return this.one(id);
  }

  // "Sold out today" lasts until the next midnight in Manila, so the product
  // can be ordered again the next morning with nothing to clear it (02 P2).
  async setSoldOut(userId: string, id: string, soldOut: boolean): Promise<SoldOutResponse> {
    const vendorProfileId = await this.prisma.$transaction(async (tx) => {
      const vendor = await this.lock(tx, userId);
      await this.own(tx, vendor.id, id);
      await tx.product.update({ where: { id }, data: { soldOutUntil: soldOut ? endOfManilaDay(new Date()) : null } });
      return vendor.id;
    });
    await this.refreshPages(vendorProfileId);
    const waitingOrderCount = await this.prisma.order.count({ where: { vendorProfileId, status: 'placed', items: { some: { productId: id } } } });
    return { product: await this.one(id), waitingOrderCount };
  }

  // Move up and Move down send the whole new order (02 P2).
  async sort(userId: string, productIds: string[]): Promise<VendorProducts> {
    const vendorProfileId = await this.prisma.$transaction(async (tx) => {
      const vendor = await this.lock(tx, userId);
      const current = await tx.product.findMany({ where: { vendorProfileId: vendor.id, ...live }, select: { id: true } });
      const mine = new Set(current.map((p) => p.id));
      if (productIds.length !== mine.size || new Set(productIds).size !== productIds.length || productIds.some((p) => !mine.has(p))) {
        throw new BadRequestException('Your products changed. Refresh and try again.');
      }
      for (const [sortOrder, productId] of productIds.entries()) await tx.product.update({ where: { id: productId }, data: { sortOrder } });
      return vendor.id;
    });
    await this.refreshPages(vendorProfileId);
    return this.list(userId);
  }

  // A soft delete: order items will keep pointing here (00 §4).
  async remove(userId: string, id: string) {
    const vendorProfileId = await this.prisma.$transaction(async (tx) => {
      const vendor = await this.lock(tx, userId);
      await this.own(tx, vendor.id, id);
      const photos = await tx.productPhoto.findMany({ where: { productId: id }, select: { fileId: true } });
      await retireFiles(tx, photos.map((p) => p.fileId), []);
      // Order items keep the name and price, not photos, so the rows go and
      // the cleanup job can remove the files.
      await tx.productPhoto.deleteMany({ where: { productId: id } });
      await tx.product.update({ where: { id }, data: { deletedAt: new Date() } });
      return vendor.id;
    });
    await this.refreshPages(vendorProfileId);
  }

  private async lock(tx: Tx, userId: string) {
    await lockVendor(tx, userId);
    return vendorProfile(tx, userId);
  }

  // Another vendor's product, or a deleted one, is Not found, so ids can't be probed.
  private async own(tx: Tx, vendorProfileId: string, id: string) {
    const product = await tx.product.findFirst({ where: { id, vendorProfileId, ...live } });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  // One of the vendor's own active categories (or the product's current one,
  // kept while unchanged), and their own ready product photos that no other
  // product uses, since removing a photo from one product retires the file.
  private async assertUsable(tx: Tx, vendorProfileId: string, userId: string, input: Input, current?: { id: string; categoryId: string }) {
    if (input.categoryId !== current?.categoryId) {
      const category = await tx.category.findFirst({ where: { id: input.categoryId, isActive: true, vendors: { some: { vendorProfileId } } } });
      if (!category) throw new BadRequestException("Pick one of your shop's categories");
    }
    for (const fileId of input.photoFileIds) {
      await assertAttachable(tx, fileId, userId, 'product_photo');
      const elsewhere = await tx.productPhoto.findFirst({ where: { fileId, ...(current ? { productId: { not: current.id } } : {}) } });
      if (elsewhere) throw new BadRequestException('This file cannot be used here');
    }
  }

  private async one(id: string) {
    return this.toVendorProduct(await this.prisma.product.findUniqueOrThrow({ where: { id }, include: productInclude }));
  }

  private toVendorProduct(p: ProductRow, now = new Date()): VendorProduct {
    const soldOut = p.soldOutUntil !== null && p.soldOutUntil > now;
    const reason: NotOrderableReason | null = !p.isActive
      ? 'inactive'
      : soldOut
        ? 'sold_out'
        : appConfig().orderExcludedCategorySlugs.includes(p.category.slug)
          ? 'category_excluded'
          : null;
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      price: Number(p.price),
      currency: p.currency,
      categoryId: p.categoryId,
      categoryName: p.category.name,
      isActive: p.isActive,
      soldOut,
      soldOutUntil: p.soldOutUntil?.toISOString() ?? null,
      orderable: reason === null,
      notOrderableReason: reason,
      photos: p.photos.map((ph) => ({ id: ph.fileId, url: this.files.url(ph.file.storageKey) })),
      sortOrder: p.sortOrder,
    };
  }

  // The vendor page, and the live events where their slot is confirmed, which
  // show their products (01 §5.1). After the change is committed.
  private async refreshPages(vendorProfileId: string) {
    const events = await this.prisma.slotAssignment.findMany({
      where: { vendorProfileId, status: 'reserved', event: { status: 'announced', endsAt: { gte: new Date() } } },
      select: { eventId: true },
      distinct: ['eventId'],
    });
    void this.refresh.refresh([tags.vendor(vendorProfileId), ...events.map((e) => tags.event(e.eventId))]);
  }
}
