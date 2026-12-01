import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';
import { AddressesController } from './addresses.controller.js';
import { AddressesService } from './addresses.service.js';
import { PLACE_SEARCH_LIMITS } from './place-search.js';

@Module({ imports: [ThrottlerModule.forRoot(PLACE_SEARCH_LIMITS)], controllers: [AccountsController, AddressesController], providers: [AccountsService, AddressesService] })
export class AccountsModule {}
