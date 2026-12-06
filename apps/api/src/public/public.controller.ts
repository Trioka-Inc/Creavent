import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query, UseGuards } from '@nestjs/common';
import { normalizeIp, SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { listingQuerySchema, listingSchema, marketViewSchema, pastEventsQuerySchema, pastEventsSchema, publicEventResponseSchema, publicMarketResponseSchema, publicOrganizerPageSchema, publicSitemapSchema, publicVendorPageSchema } from '@creavent/shared';
import type { z } from 'zod';
import { clientIp } from '../auth/client-ip.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { PublicMarketService } from './public-market.service.js';
import { PublicPagesService } from './public-pages.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// Per client address (the one our proxies saw, as sign-in limits use; IPv6 by /64 subnet), so one browser
// can't inflate the view counts. The named limits are the app's (PLACE_SEARCH_LIMITS), set again here, and
// loose: a crowd on one venue Wi-Fi or carrier NAT shares an address. No day limit, so a record lasts a
// minute at most.
// Behind a web app on a public host (Vercel), the address comes from the web app's proxy, believed only with
// PROXY_SECRET (auth/trusted-proxy.ts). The daily caps (VIEW_CAPS) bound what any one caller can add.
@Injectable()
class ClientThrottler extends ThrottlerGuard {
  protected async getTracker(req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    return normalizeIp(clientIp(req.headers['x-forwarded-for'], req.ip ?? ''), this.ipv6SubnetPrefix);
  }
}
const VIEW_LIMITS = { second: { limit: 5, ttl: 1_000 }, minute: { limit: 120, ttl: 60_000 } };

// Public pages, read without a session so the web app can cache them for
// everyone (decision Q1). Signed-in viewers also ask /api/events/:slug for
// their own view.
@Controller('public')
export class PublicController {
  constructor(
    private readonly pages: PublicPagesService,
    private readonly markets: PublicMarketService,
  ) {}

  @Get('events')
  @ResponseSchema(listingSchema)
  listing(@Query({ schema: listingQuerySchema }) query: z.output<typeof listingQuerySchema>) {
    return this.pages.listing(query);
  }

  // Past events for a landing page with nothing coming up (docs/seo-plan.md, PR 2).
  @Get('past-events')
  @ResponseSchema(pastEventsSchema)
  pastEvents(@Query({ schema: pastEventsQuerySchema }) query: z.output<typeof pastEventsQuerySchema>) {
    return this.pages.pastEvents(query.type);
  }

  @Get('events/:slug')
  @ResponseSchema(publicEventResponseSchema)
  event(@Param('slug') slug: string) {
    return this.pages.event(slug);
  }

  // The market's online page (docs/event-shop/01-data-and-api.md §5.2).
  @UseGuards(EventShopGuard)
  @Get('events/:slug/market')
  @ResponseSchema(publicMarketResponseSchema)
  market(@Param('slug') slug: string) {
    return this.markets.market(slug);
  }

  // H1's view counter (01 §5.2): the browser sends one when the market page or a product sheet opens.
  @UseGuards(EventShopGuard)
  @Post('events/:slug/market/views')
  @HttpCode(204)
  @UseGuards(ClientThrottler)
  @Throttle(VIEW_LIMITS)
  @SkipThrottle({ day: true })
  async view(@Param('slug') slug: string, @Body({ schema: marketViewSchema }) body: z.output<typeof marketViewSchema>) {
    await this.markets.countView(slug, body.productId ?? null);
  }

  @Get('organizers/:slug')
  @ResponseSchema(publicOrganizerPageSchema)
  organizer(@Param('slug') slug: string) {
    return this.pages.organizerPage(slug);
  }

  // The web app's sitemap.xml (docs/seo-plan.md, PR 1).
  @Get('sitemap')
  @ResponseSchema(publicSitemapSchema)
  sitemap() {
    return this.pages.sitemap();
  }

  @Get('vendors/:slug')
  @ResponseSchema(publicVendorPageSchema)
  vendor(@Param('slug') slug: string) {
    return this.pages.vendorPage(slug);
  }
}
