import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { adminDeliveriesQuerySchema, adminDeliveriesSchema, adminDeliverySchema, deliveryStaffActionSchema } from '@creavent/shared';
import type { z } from 'zod';
import { AdminGuard } from '../auth/admin.guard.js';
import { CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { AdminDeliveriesService } from './admin-deliveries.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/01-data-and-api.md §5.7: the staff delivery console.
@Controller('admin')
@UseGuards(AdminGuard)
@UseGuards(EventShopGuard)
export class AdminDeliveriesController {
  constructor(private readonly deliveries: AdminDeliveriesService) {}

  @Get('deliveries')
  @ResponseSchema(adminDeliveriesSchema)
  list(@Query({ schema: adminDeliveriesQuerySchema }) query: z.output<typeof adminDeliveriesQuerySchema>) {
    return this.deliveries.list(query.view);
  }

  @Get('deliveries/:id')
  @ResponseSchema(adminDeliverySchema)
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.deliveries.one(id);
  }

  @Post('deliveries/:id/actions')
  @HttpCode(200)
  @ResponseSchema(adminDeliverySchema)
  act(@CurrentUser() admin: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: deliveryStaffActionSchema }) body: z.output<typeof deliveryStaffActionSchema>) {
    return this.deliveries.act(admin.id, id, body);
  }
}
