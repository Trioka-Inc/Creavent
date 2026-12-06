import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { appConfig } from './config.js';

// The event shop's endpoints answer not found while EVENT_SHOP_ENABLED is off (docs/beta-plan.md, step 2).
// Read on every request, so a test can turn it off.
@Injectable()
export class EventShopGuard implements CanActivate {
  canActivate() {
    if (!appConfig().eventShopEnabled) throw new NotFoundException('Not found');
    return true;
  }
}
