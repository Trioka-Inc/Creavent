import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { consumerOrderSchema, consumerOrdersSchema, payOrderResponseSchema } from '@creavent/shared';
import { AuthGuard, CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { ConsumerOrdersService } from './consumer-orders.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/01-data-and-api.md §5.4. Any signed-in user.
@Controller()
@UseGuards(AuthGuard)
@UseGuards(EventShopGuard)
export class ConsumerOrdersController {
  constructor(private readonly orders: ConsumerOrdersService) {}

  @Get('orders')
  @ResponseSchema(consumerOrdersSchema)
  list(@CurrentUser() user: SessionUser) {
    return this.orders.list(user.id);
  }

  @Get('orders/:id')
  @ResponseSchema(consumerOrderSchema)
  one(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.one(user.id, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @ResponseSchema(consumerOrderSchema)
  cancel(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.cancel(user.id, id);
  }

  @Post('orders/:id/pay')
  @HttpCode(200)
  @ResponseSchema(payOrderResponseSchema)
  pay(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.pay(user.id, id);
  }

  @Post('orders/:id/payment/check')
  @HttpCode(200)
  @ResponseSchema(consumerOrderSchema)
  checkPayment(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.checkPayment(user.id, id);
  }

  @Post('orders/:id/extend-payment')
  @HttpCode(200)
  @ResponseSchema(consumerOrderSchema)
  extendPayment(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.extendPayment(user.id, id);
  }
}
