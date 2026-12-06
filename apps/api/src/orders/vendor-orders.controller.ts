import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { cancelOrderSchema, declineOrderSchema, failBoothOrderSchema, vendorOrderingResponseSchema, vendorOrderingSchema, vendorOrderSchema, vendorOrdersQuerySchema, vendorOrdersSchema } from '@creavent/shared';
import type { z } from 'zod';
import { AuthGuard, CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { VendorOrdersService } from './vendor-orders.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/01-data-and-api.md §5.5.
@Controller('vendor')
@UseGuards(AuthGuard)
@UseGuards(EventShopGuard)
export class VendorOrdersController {
  constructor(private readonly orders: VendorOrdersService) {}

  @Get('orders')
  @ResponseSchema(vendorOrdersSchema)
  inbox(@CurrentUser() user: SessionUser, @Query({ schema: vendorOrdersQuerySchema }) query: z.output<typeof vendorOrdersQuerySchema>) {
    return this.orders.inbox(user.id, query.view);
  }

  @Get('orders/:id')
  @ResponseSchema(vendorOrderSchema)
  one(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.one(user.id, id);
  }

  @Post('orders/:id/accept')
  @HttpCode(200)
  @ResponseSchema(vendorOrderSchema)
  accept(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.accept(user.id, id);
  }

  @Post('orders/:id/decline')
  @HttpCode(200)
  @ResponseSchema(vendorOrderSchema)
  decline(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: declineOrderSchema }) body: z.output<typeof declineOrderSchema>) {
    return this.orders.decline(user.id, id, body);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @ResponseSchema(vendorOrderSchema)
  cancel(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: cancelOrderSchema }) body: z.output<typeof cancelOrderSchema>) {
    return this.orders.cancel(user.id, id, body.reason);
  }

  @Post('orders/:id/cannot-hand-over')
  @HttpCode(200)
  @ResponseSchema(vendorOrderSchema)
  cannotHandOver(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: failBoothOrderSchema }) body: z.output<typeof failBoothOrderSchema>) {
    return this.orders.cannotHandOver(user.id, id, body.reason);
  }

  @Put('ordering')
  @ResponseSchema(vendorOrderingResponseSchema)
  ordering(@CurrentUser() user: SessionUser, @Body({ schema: vendorOrderingSchema }) body: z.output<typeof vendorOrderingSchema>) {
    return this.orders.setOrdering(user.id, body.enabled);
  }
}
