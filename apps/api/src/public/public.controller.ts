import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query, UseGuards } from '@nestjs/common';
import { normalizeIp, SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { listingQuerySchema, listingSchema, marketViewSchema, publicEventResponseSchema, publicMarketResponseSchema, publicOrganizerPageSchema, publicVendorPageSchema } from '@creavent/shared';
import type { z } from 'zod';
import { clientIp } from '../auth/client-ip.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { PublicMarketService } from './public-market.service.js';
import { PublicPagesService } from './public-pages.service.js';

// Per client address (the one our proxies saw, as sign-in limits use; IPv6 by /64 subnet), so one browser
// can't inflate the view counts. The named limits are the app's (PLACE_SEARCH_LIMITS), set again here, and
// loose: a crowd on one venue Wi-Fi or carrier NAT shares an address. No day limit, so a record lasts a
// minute at most.
// shortcut: a caller who skips the proxies can pick its X-Forwarded-For and dodge the limit, as with sign-ins;
// the daily caps (VIEW_CAPS) bound what they can add. Authenticate the proxy before a pilot's numbers matter.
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

  @Get('events/:slug')
  @ResponseSchema(publicEventResponseSchema)
  event(@Param('slug') slug: string) {
    return this.pages.event(slug);
  }

  // The market's online page (docs/event-shop/01-data-and-api.md §5.2).
  @Get('events/:slug/market')
  @ResponseSchema(publicMarketResponseSchema)
  market(@Param('slug') slug: string) {
    return this.markets.market(slug);
  }

  // H1's view counter (01 §5.2): the browser sends one when the market page or a product sheet opens.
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

  @Get('vendors/:slug')
  @ResponseSchema(publicVendorPageSchema)
  vendor(@Param('slug') slug: string) {
    return this.pages.vendorPage(slug);
  }
}
