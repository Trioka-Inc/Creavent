import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { adminRefundsQuerySchema, adminRefundsSchema, failBoothOrderSchema, okResponseSchema, recordRefundSchema } from '@creavent/shared';
import type { z } from 'zod';
import { AdminGuard } from '../auth/admin.guard.js';
import { CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/05-multi-booth-basket.md §6.3: one booth closed as failed, and refunds.
@Controller('admin')
@UseGuards(AdminGuard)
@UseGuards(EventShopGuard)
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Post('orders/:id/booths/:orderId/fail')
  @HttpCode(200)
  @ResponseSchema(okResponseSchema)
  failBooth(
    @CurrentUser() admin: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body({ schema: failBoothOrderSchema }) body: z.output<typeof failBoothOrderSchema>,
  ) {
    return this.orders.failBooth(admin.id, id, orderId, body.reason);
  }

  @Get('refunds')
  @ResponseSchema(adminRefundsSchema)
  refunds(@Query({ schema: adminRefundsQuerySchema }) query: z.output<typeof adminRefundsQuerySchema>) {
    return this.orders.refunds(query.view);
  }

  @Post('refunds/:id/record')
  @HttpCode(200)
  @ResponseSchema(okResponseSchema)
  record(@CurrentUser() admin: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: recordRefundSchema }) body: z.output<typeof recordRefundSchema>) {
    return this.orders.recordRefund(admin.id, id, body.note);
  }
}
