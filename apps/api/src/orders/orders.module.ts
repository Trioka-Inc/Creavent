import { Module } from '@nestjs/common';
import { OrderPaymentsModule } from '../order-payments/order-payments.module.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { ConsumerOrdersController } from './consumer-orders.controller.js';
import { ConsumerOrdersService } from './consumer-orders.service.js';
import { OrderingController } from './ordering.controller.js';
import { OrderingService } from './ordering.service.js';
import { VendorOrdersController } from './vendor-orders.controller.js';
import { VendorOrdersService } from './vendor-orders.service.js';

// Ordering from a booth (docs/event-shop/01-data-and-api.md §5.4, §5.5).
@Module({
  imports: [OrderPaymentsModule],
  controllers: [OrderingController, ConsumerOrdersController, VendorOrdersController, AdminOrdersController],
  providers: [OrderingService, ConsumerOrdersService, VendorOrdersService, AdminOrdersService],
})
export class OrdersModule {}
