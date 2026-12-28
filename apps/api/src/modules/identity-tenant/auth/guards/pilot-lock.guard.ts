import { ForbiddenException, Injectable, type CanActivate } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { withReason } from '../../../../common/reason';
import type { Env } from '../../../../common/config/env.validation';

/**
 * docs/PILOT.md: account administration is not part of the pilot. Hiding the
 * screen is not enough, because every anonymous visitor holds the shared Owner's
 * session: one request suspending or demoting a persona would lock everyone
 * out until someone repaired the database by hand.
 */
@Injectable()
export class PilotLockGuard implements CanActivate {
  constructor(private readonly configService: ConfigService<Env, true>) {}

  canActivate(): boolean {
    if (this.configService.get('PILOT_AUTO_LOGIN', { infer: true })) {
      throw new ForbiddenException(
        withReason('identity.pilotLocked', 'Account administration is turned off in the pilot.'),
      );
    }
    return true;
  }
}
