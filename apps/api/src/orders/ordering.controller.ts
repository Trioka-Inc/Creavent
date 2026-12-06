import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiCreatedResponse } from '@nestjs/swagger';
import { consumerOrderSchema, orderingStatusSchema, orderQuoteRequestSchema, orderQuoteSchema, placeOrderSchema } from '@creavent/shared';
import type { z } from 'zod';
import { AuthGuard, CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { OrderingService } from './ordering.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/01-data-and-api.md §5.4, and the live ordering status
// (00-overview.md §4), which is public and never cached.
@Controller('events/:slug')
@UseGuards(EventShopGuard)
export class OrderingController {
  constructor(private readonly ordering: OrderingService) {}

  @Get('ordering')
  @Header('Cache-Control', 'no-store')
  @ResponseSchema(orderingStatusSchema)
  status(@Param('slug') slug: string) {
    return this.ordering.status(slug);
  }

  @Post('orders/quote')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  @ResponseSchema(orderQuoteSchema)
  quote(@CurrentUser() user: SessionUser, @Param('slug') slug: string, @Body({ schema: orderQuoteRequestSchema }) body: z.output<typeof orderQuoteRequestSchema>) {
    return this.ordering.quote(user.id, slug, body);
  }

  @Post('orders')
  @UseGuards(AuthGuard)
  @ApiCreatedResponse({ standardSchema: consumerOrderSchema })
  place(@CurrentUser() user: SessionUser, @Param('slug') slug: string, @Body({ schema: placeOrderSchema }) body: z.output<typeof placeOrderSchema>) {
    return this.ordering.place(user.id, slug, body);
  }
}
