import { Module } from '@nestjs/common';
import { ProductsService } from './products.service.js';
import { VendorProductsController } from './vendor-products.controller.js';

@Module({ controllers: [VendorProductsController], providers: [ProductsService] })
export class ProductsModule {}
