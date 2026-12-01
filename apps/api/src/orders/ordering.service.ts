import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { formatPeso, googleMapsUrl, type OrderingStatus, type OrderQuote, type orderItemsInputSchema, type placeOrderSchema } from '@creavent/shared';
import type { z } from 'zod';
import { slotLabel } from '../applications/slot-status.js';
import { appConfig, deliveryFeeConfig } from '../config.js';
import { FilesService } from '../files/files.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { OutboxService } from '../notifications/outbox.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { computeDeliveryFee } from './delivery-fee.js';
import { orderMoney } from './order-money.js';
import { queuePlacedEmails } from './order-status.js';
import { orderInclude, toConsumerOrder } from './order-views.js';
import { boothTakesOrders, eventTakesOrders, eventWindow } from './ordering-window.js';

// Proposed (04 §5 Q9).
const MAX_ORDERS_PER_HOUR = 10;
// DELIVERY_PROVIDER values whose fee is the distance formula (01 §5.8).
const formulaProvider = () => ['test_courier', 'staff_maxim'].includes(appConfig().deliveryProvider);
const UNAVAILABLE = 'Ordering is temporarily unavailable';
const TOO_FAR = 'Too far for delivery from this market.';

type Items = z.output<typeof orderItemsInputSchema>;
type Db = Tx | PrismaService;

// The live ordering status, the quote and placing an order
// (docs/event-shop/00-overview.md §4, 01-data-and-api.md §5.4, §5.8).
@Injectable()
export class OrderingService {
  private readonly logger = new Logger('Ordering');
  // Read once at start (01 §8). A bad fee key never stops the app: ordering
  // answers 503 and the market page hides ordering.
  private readonly fees = deliveryFeeConfig();

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly outbox: OutboxService,
  ) {
    if (!this.fees.available) this.logger.error(`Ordering is off until the delivery fee config is fixed: ${this.fees.reasons.join('; ')}`);
  }

  // shortcut: grabexpress quotes come from the courier, which isn't wired yet,
  // so ordering is off with it. The test courier and staff_maxim charge the formula.
  private feeConfig() {
    if (!this.fees.available || !formulaProvider()) throw new ServiceUnavailableException(UNAVAILABLE);
    return this.fees.config;
  }

  // Read by the market and booth pages on load and every minute, never
  // cached (00 §4: ordering status is always live).
  async status(slug: string): Promise<OrderingStatus> {
    const event = await this.prisma.event.findUnique({
      where: { slug },
      include: { assignments: { where: { status: 'reserved' }, include: { slots: { include: { slot: true } }, vendorProfile: { include: { user: { include: { roles: { where: { role: 'vendor' } } } } } } } } },
    });
    if (!event || event.hostVendorProfileId !== null || event.moderationState !== 'visible' || (event.status !== 'announced' && event.status !== 'completed') || !event.startsAt || !event.endsAt) {
      throw new NotFoundException('Market not found');
    }
    const config = appConfig();
    const formula = formulaProvider();
    return {
      serverTime: new Date().toISOString(),
      enabled: eventTakesOrders(event) && this.fees.available && formula,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
      cutoffMinutes: config.orderCutoffMinutes,
      acceptMinutes: config.orderAcceptMinutes,
      deliveryFeeFrom: formula && this.fees.available ? Number(this.fees.config.baseFee) : null,
      deliveryCities: config.deliveryAreaCities,
      eventName: event.name,
      venueName: event.venueName,
      // A suspended vendor or a deleted account leaves the market page, so it leaves here too (public-market.service.ts).
      booths: event.assignments
        .filter((a) => a.vendorProfile.slug !== null && a.vendorProfile.user.deletedAt === null && a.vendorProfile.user.roles[0] !== undefined && a.vendorProfile.user.roles[0].suspendedAt === null)
        .map((a) => ({
          vendorProfileId: a.vendorProfileId,
          slug: a.vendorProfile.slug,
          shopName: a.vendorProfile.shopName,
          slotLabel: slotLabel(a.slots),
          takingOrders: boothTakesOrders({ assignmentStatus: a.status, ordersEnabledAt: a.vendorProfile.ordersEnabledAt, roleSuspendedAt: a.vendorProfile.user.roles[0]?.suspendedAt, userDeletedAt: a.vendorProfile.user.deletedAt }),
        })),
    };
  }

  // The fee for one address at one booth, with or without items (01 §5.4).
  // Without an address, only the items and subtotal (02 P5: the checkout
  // shows the basket before the first address is added).
  // The same guards as placing an order, without the phone and hourly checks.
  async quote(userId: string, slug: string, input: { vendorProfileId: string; addressId?: string; items?: Items }): Promise<OrderQuote> {
    const fees = this.feeConfig();
    const now = new Date();
    const { event, vendor } = await this.booth(this.prisma, slug, input.vendorProfileId, now);
    const delivery = input.addressId ? this.delivery(event, await this.address(this.prisma, userId, input.addressId), fees) : null;
    const quoted = delivery ? { inRange: delivery.inRange, fee: delivery.inRange ? Number(delivery.fee) : null, distanceKm: Number(delivery.distanceKm), basis: 'formula' as const } : undefined;
    if (!input.items) return { delivery: quoted };
    const products = await this.products(this.prisma, vendor, input.items, now);
    const money = orderMoney(products.map((p, i) => ({ unitPrice: p.price, quantity: input.items![i]!.quantity })), delivery?.inRange ? delivery.fee : new Prisma.Decimal(0), new Prisma.Decimal(0));
    return {
      delivery: quoted,
      items: products.map((p, i) => ({
        productId: p.id,
        name: p.name,
        photoUrl: p.photos[0] ? this.files.url(p.photos[0].file.storageKey) : null,
        unitPrice: Number(p.price),
        quantity: input.items![i]!.quantity,
        lineTotal: Number(money.lines[i]),
      })),
      subtotal: Number(money.subtotal),
      total: delivery?.inRange ? Number(money.total) : null,
    };
  }

  async place(userId: string, slug: string, input: z.output<typeof placeOrderSchema>) {
    const fees = this.feeConfig();
    const config = appConfig();
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        // One consumer's orders one at a time, so the hourly limit holds (01 §3.5). Busy means a double tap:
        // answered at once, never a wait that outlasts the transaction on a slow database.
        const [{ locked }] = await tx.$queryRaw<[{ locked: boolean }]>`SELECT pg_try_advisory_xact_lock(hashtext(${`order:${userId}`}::text)) AS locked`;
        if (!locked) throw new ConflictException('Your last order is still being placed. Wait a moment, then check your orders.');
        const now = new Date();
        const consumer = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        if (!consumer.phone) throw new ForbiddenException('Add your mobile number first');
        const lastHour = await tx.order.count({ where: { consumerUserId: userId, placedAt: { gt: new Date(now.getTime() - 3_600_000) } } });
        if (lastHour >= MAX_ORDERS_PER_HOUR) throw new HttpException('You placed a lot of orders in the last hour. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
        const { event, vendor, assignment } = await this.booth(tx, slug, input.vendorProfileId, now);
        if (vendor.userId === userId) throw new ForbiddenException("You can't order from your own booth");
        const address = await this.address(tx, userId, input.addressId);
        const products = await this.products(tx, vendor, input.items, now);
        // The order uses the database's prices, never the request's (01 §5.4).
        const changed = products.filter((p, i) => !p.price.eq(input.items[i]!.unitPrice));
        if (changed.length) {
          const first = changed[0]!;
          const was = input.items[products.indexOf(first)]!.unitPrice;
          throw new ConflictException({
            message: `The price of ${first.name} changed from ${formatPeso(was)} to ${formatPeso(Number(first.price))}. Check your basket and place the order again.`,
            details: changed.map((p) => ({ path: p.id, message: `Now ${formatPeso(Number(p.price))}` })),
          });
        }
        const delivery = this.delivery(event, address, fees);
        if (!delivery.inRange) throw new ConflictException(TOO_FAR);
        if (!delivery.fee.eq(input.deliveryFee)) throw new ConflictException(`The delivery fee changed to ${formatPeso(Number(delivery.fee))}. Check it and place the order again.`);
        const rate = new Prisma.Decimal(config.orderCommissionRate);
        const money = orderMoney(products.map((p, i) => ({ unitPrice: p.price, quantity: input.items[i]!.quantity })), delivery.fee, rate);
        const venue = { latitude: Number(event.latitude), longitude: Number(event.longitude) };
        const pin = { latitude: Number(address.latitude), longitude: Number(address.longitude) };
        const order = await tx.order.create({
          data: {
            eventId: event.id,
            slotAssignmentId: assignment.id,
            vendorProfileId: vendor.id,
            consumerUserId: userId,
            subtotal: money.subtotal,
            deliveryFee: delivery.fee,
            deliveryDistanceKm: delivery.distanceKm,
            deliveryFeeBasis: delivery.basis,
            commissionRate: rate,
            commissionAmount: money.commissionAmount,
            total: money.total,
            // Copied now, so later profile or address edits change nothing (01 §9.2).
            pickupSnapshot: {
              shopName: vendor.shopName,
              vendorName: vendor.user.fullName,
              vendorPhone: vendor.user.phone,
              slotLabel: slotLabel(assignment.slots) + (assignment.slots[0]?.slot.section ? ` (${assignment.slots[0].slot.section})` : ''),
              eventName: event.name,
              venueName: event.venueName,
              addressLine: event.addressLine,
              barangay: event.barangay,
              city: event.city,
              province: event.province,
              landmark: event.landmark,
              plusCode: event.plusCode,
              ...venue,
              mapsUrl: googleMapsUrl(venue.latitude, venue.longitude),
              entryNotes: event.ingressInfo,
            },
            dropoffSnapshot: {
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
            },
            // The privacy notice was shown beside Place order (00 §4).
            courierConsentAt: now,
            placedAt: now,
            acceptBy: new Date(now.getTime() + config.orderAcceptMinutes * 60_000),
            items: {
              create: products.map((p, i) => ({ productId: p.id, nameSnapshot: p.name, unitPrice: p.price, quantity: input.items[i]!.quantity, lineTotal: money.lines[i]! })),
            },
          },
        });
        await queuePlacedEmails(tx, this.outbox, order.id);
        return order.id;
        // Above Prisma's 5 s default: the free database can be slow, and this one does a lot.
      }, { timeout: 15_000 });
      return toConsumerOrder(await this.prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude }), this.files);
    } catch (error) {
      // orders_one_placed_per_booth_key: a double tap on Place order.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('You already have an order waiting at this booth');
      throw error;
    }
  }

  // The event's window, and the vendor's reserved slot there, taking orders.
  private async booth(db: Db, slug: string, vendorProfileId: string, now: Date) {
    const event = await db.event.findUnique({ where: { slug } });
    const vendor = await db.vendorProfile.findUnique({ where: { id: vendorProfileId }, include: { user: { include: { roles: { where: { role: 'vendor' } } } } } });
    // The same Not found as the live status (status above).
    if (!event || event.hostVendorProfileId !== null || event.moderationState !== 'visible' || (event.status !== 'announced' && event.status !== 'completed')) {
      throw new NotFoundException('Market not found');
    }
    if (!vendor) throw new NotFoundException('Booth not found');
    const window = eventWindow(event, now, appConfig().orderCutoffMinutes);
    if (!window) throw new ConflictException("Ordering isn't open at this market.");
    if (!window.open) {
      if (!window.nextOpensAt) throw new ConflictException('Ordering has ended for this market.');
      throw new ConflictException(window.reason === 'after_cutoff' ? 'Ordering closed for today. Your basket is kept for the next market day.' : "Ordering isn't open yet. Your basket is kept until it opens.");
    }
    const assignment = await db.slotAssignment.findFirst({ where: { eventId: event.id, vendorProfileId, status: 'reserved' }, include: { slots: { include: { slot: true } } } });
    if (!assignment || !boothTakesOrders({ assignmentStatus: assignment.status, ordersEnabledAt: vendor.ordersEnabledAt, roleSuspendedAt: vendor.user.roles[0]?.suspendedAt, userDeletedAt: vendor.user.deletedAt })) {
      throw new ConflictException(`${vendor.shopName} isn't taking orders right now.`);
    }
    return { event, vendor, assignment };
  }

  private async address(db: Db, userId: string, id: string) {
    const address = await db.deliveryAddress.findFirst({ where: { id, userId, deletedAt: null } });
    if (!address) throw new NotFoundException('Address not found');
    return address;
  }

  // An address outside DELIVERY_AREA_CITIES reads as too far (02 P5).
  private delivery(event: { latitude: Prisma.Decimal | null; longitude: Prisma.Decimal | null }, address: { latitude: Prisma.Decimal | null; longitude: Prisma.Decimal | null; city: string | null }, fees: ReturnType<OrderingService['feeConfig']>) {
    const result = computeDeliveryFee({ latitude: Number(event.latitude), longitude: Number(event.longitude) }, { latitude: Number(address.latitude), longitude: Number(address.longitude) }, fees);
    if (!appConfig().deliveryAreaCities.includes(address.city ?? '')) return { inRange: false as const, distanceKm: result.distanceKm };
    return result;
  }

  // The products in the order of the request, each from this booth and
  // orderable (2.4). A configured slug that matches no category stops
  // ordering, so a typo can never let food through (fail closed, 01 §5.4).
  private async products(db: Db, vendor: { id: string; shopName: string }, items: { productId: string }[], now: Date) {
    const slugs = appConfig().orderExcludedCategorySlugs;
    const excluded = await db.category.findMany({ where: { slug: { in: slugs } } });
    if (excluded.length !== new Set(slugs).size) {
      this.logger.error(`ORDER_EXCLUDED_CATEGORY_SLUGS has a slug that matches no category: ${slugs.join(', ')}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    const rows = await db.product.findMany({ where: { id: { in: items.map((i) => i.productId) } }, include: { photos: { include: { file: true }, orderBy: { sortOrder: 'asc' }, take: 1 } } });
    const byId = new Map(rows.map((p) => [p.id, p]));
    const products = items.map((i) => byId.get(i.productId));
    if (products.some((p) => !p || p.vendorProfileId !== vendor.id)) throw new BadRequestException(`Every item must come from ${vendor.shopName}`);
    const excludedIds = new Set(excluded.map((c) => c.id));
    const gone = products.filter((p) => !p!.isActive || p!.deletedAt || (p!.soldOutUntil && p!.soldOutUntil > now) || excludedIds.has(p!.categoryId));
    if (gone.length) {
      throw new ConflictException({
        message: gone.length === 1 ? `${gone[0]!.name} isn't available anymore.` : "Some items aren't available anymore.",
        details: gone.map((p) => ({ path: p!.id, message: 'Not available anymore' })),
      });
    }
    return products.map((p) => p!);
  }
}
