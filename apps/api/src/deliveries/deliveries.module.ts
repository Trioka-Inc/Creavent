import { Module } from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { AdminDeliveriesController } from './admin-deliveries.controller.js';
import { AdminDeliveriesService } from './admin-deliveries.service.js';
import { configuredProviders, DELIVERY_PROVIDERS } from './provider.js';

// Deliveries (docs/event-shop/01-data-and-api.md §5.7, 03-payments-and-delivery.md §3, §4).
@Module({ controllers: [AdminDeliveriesController], providers: [AdminDeliveriesService, AdminGuard, { provide: DELIVERY_PROVIDERS, useFactory: () => configuredProviders() }] })
export class DeliveriesModule {}
