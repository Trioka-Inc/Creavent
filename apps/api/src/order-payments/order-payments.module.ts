import { Module } from '@nestjs/common';
import { mayaClient } from './maya-client.js';
import { MayaWebhookController } from './maya-webhook.controller.js';
import { MAYA_SANDBOX_WEBHOOK_KEYS } from './maya-webhook.js';
import { MAYA, MAYA_WEBHOOK_KEYS, PaymentsService } from './payments.service.js';

// Consumer order payments with Maya Checkout in its sandbox (docs/event-shop/03-payments-and-delivery.md §2).
@Module({
  controllers: [MayaWebhookController],
  providers: [PaymentsService, { provide: MAYA, useFactory: () => mayaClient() }, { provide: MAYA_WEBHOOK_KEYS, useValue: MAYA_SANDBOX_WEBHOOK_KEYS }],
  exports: [PaymentsService],
})
export class OrderPaymentsModule {}
