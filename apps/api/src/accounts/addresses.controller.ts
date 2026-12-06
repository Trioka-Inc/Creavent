import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCreatedResponse } from '@nestjs/swagger';
import { addressesSchema, addressInputSchema, addressLocationSchema, addressSchema, pinSchema, placeSearchQuerySchema, placeSearchSchema } from '@creavent/shared';
import type { z } from 'zod';
import { AuthGuard, CurrentUser, type SessionUser } from '../auth/auth.guard.js';
import { ResponseSchema } from '../response-schema.decorator.js';
import { AddressesService } from './addresses.service.js';
import { PerUserThrottler, searchPlaces } from './place-search.js';
import { EventShopGuard } from '../event-shop.guard.js';

// Delivery addresses for any signed-in user (docs/event-shop/01-data-and-api.md §5.3).
@Controller('me/addresses')
@UseGuards(AuthGuard)
@UseGuards(EventShopGuard)
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  @ResponseSchema(addressesSchema)
  list(@CurrentUser() user: SessionUser) {
    return this.addresses.list(user.id);
  }

  // Places for the map's search box. Stores nothing.
  @Get('search')
  @UseGuards(PerUserThrottler)
  @ResponseSchema(placeSearchSchema)
  search(@Query({ schema: placeSearchQuerySchema }) query: z.output<typeof placeSearchQuerySchema>) {
    return searchPlaces(query.q);
  }

  // The barangay, city and Plus Code of a pin before it is saved, so the form
  // can show them as the pin moves. Stores nothing.
  @Post('locate')
  @HttpCode(200)
  @ResponseSchema(addressLocationSchema)
  locate(@Body({ schema: pinSchema }) body: z.output<typeof pinSchema>) {
    return this.addresses.locate(body);
  }

  @Post()
  @ApiCreatedResponse({ standardSchema: addressSchema })
  @ResponseSchema(addressSchema)
  create(@CurrentUser() user: SessionUser, @Body({ schema: addressInputSchema }) body: z.output<typeof addressInputSchema>) {
    return this.addresses.create(user.id, body);
  }

  @Put(':id')
  @ResponseSchema(addressSchema)
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: addressInputSchema }) body: z.output<typeof addressInputSchema>,
  ) {
    return this.addresses.update(user.id, id, body);
  }

  @Post(':id/default')
  @HttpCode(200)
  @ResponseSchema(addressesSchema)
  makeDefault(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.addresses.makeDefault(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.addresses.remove(user.id, id);
  }
}
