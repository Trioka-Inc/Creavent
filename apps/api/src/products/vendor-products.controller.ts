import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiCreatedResponse } from '@nestjs/swagger';
import { productInputSchema, productSortSchema, soldOutResponseSchema, soldOutSchema, vendorProductSchema, vendorProductsSchema } from '@creavent/shared';
import type { z } from 'zod';
import { AuthGuard, CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { ProductsService } from './products.service.js';
import { EventShopGuard } from '../event-shop.guard.js';

// docs/event-shop/01-data-and-api.md §5.1.
@Controller('vendor/products')
@UseGuards(AuthGuard)
@UseGuards(EventShopGuard)
export class VendorProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ResponseSchema(vendorProductsSchema)
  list(@CurrentUser() user: SessionUser) {
    return this.products.list(user.id);
  }

  @Post()
  @ApiCreatedResponse({ standardSchema: vendorProductSchema })
  create(@CurrentUser() user: SessionUser, @Body({ schema: productInputSchema }) body: z.output<typeof productInputSchema>) {
    return this.products.create(user.id, body);
  }

  // Before :id, so "sort" is never read as a product id.
  @Put('sort')
  @ResponseSchema(vendorProductsSchema)
  sort(@CurrentUser() user: SessionUser, @Body({ schema: productSortSchema }) body: z.output<typeof productSortSchema>) {
    return this.products.sort(user.id, body.productIds);
  }

  @Put(':id')
  @ResponseSchema(vendorProductSchema)
  update(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: productInputSchema }) body: z.output<typeof productInputSchema>) {
    return this.products.update(user.id, id, body);
  }

  @Put(':id/sold-out')
  @ResponseSchema(soldOutResponseSchema)
  soldOut(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: soldOutSchema }) body: z.output<typeof soldOutSchema>) {
    return this.products.setSoldOut(user.id, id, body.soldOut);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.remove(user.id, id);
  }
}
