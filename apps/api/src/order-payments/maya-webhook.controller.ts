import { Body, Controller, Headers, HttpCode, Ip, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ResponseSchema } from '../response-schema.decorator.js';
import { PaymentsService } from './payments.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/01-data-and-api.md §5.6. No session guard: Maya's signature is the check.
@Controller('webhooks')
@UseGuards(EventShopGuard)
export class MayaWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('maya')
  @HttpCode(200)
  @ResponseSchema(z.object({ received: z.boolean() }))
  maya(@Headers('x-maya-webhook-signature') signature: string | undefined, @Headers('x-maya-webhook-timestamp') timestamp: string | undefined, @Body() body: unknown, @Ip() ip: string) {
    return this.payments.webhook({ signature, timestamp }, body, ip);
  }
}
