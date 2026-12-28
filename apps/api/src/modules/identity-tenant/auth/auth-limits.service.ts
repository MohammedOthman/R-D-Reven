import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AttemptLimiter, type AttemptLimit } from '../../../common/attempt-limiter';
import { TooManyAttemptsException } from '../../../common/too-many-attempts';

const QUARTER_HOUR_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * How often someone may try the endpoints that take a password or send an
 * email. `address` comes from `clientAddress` and may be an edge server many
 * people share, so a limit on it alone is generous and a tight one always
 * names the account too. Renewing and ending a session are never limited:
 * refusing those would sign people out, or keep them signed in.
 */
@Injectable()
export class AuthLimits {
  private readonly limiter = new AttemptLimiter();

  /** Runs `attempt`, counting it only if the credentials turn out to be wrong. */
  async signIn<T>(email: string, address: string, attempt: () => Promise<T>): Promise<T> {
    const account = email.toLowerCase();
    const here: AttemptLimit = {
      key: `sign-in ${address} ${account}`,
      max: 10,
      windowMs: QUARTER_HOUR_MS,
    };
    const everywhere: AttemptLimit[] = [
      { key: `sign-in-account ${account}`, max: 50, windowMs: QUARTER_HOUR_MS },
      { key: `sign-in-address ${address}`, max: 300, windowMs: QUARTER_HOUR_MS },
    ];
    this.take([here, ...everywhere]);
    try {
      const result = await attempt();
      this.limiter.refund(everywhere);
      this.limiter.clear(here);
      return result;
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) this.limiter.refund([here, ...everywhere]);
      throw error;
    }
  }

  signUp(address: string): void {
    this.take([{ key: `sign-up ${address}`, max: 100, windowMs: HOUR_MS }]);
  }

  acceptInvitation(address: string): void {
    this.take([{ key: `accept-invite ${address}`, max: 100, windowMs: HOUR_MS }]);
  }

  /** False when this account has been sent enough emails. The caller must not say so. */
  mayRequestReset(email: string): boolean {
    const key = `reset ${email.toLowerCase()}`;
    return this.limiter.take([{ key, max: 5, windowMs: HOUR_MS }]) === 0;
  }

  private take(limits: AttemptLimit[]): void {
    const seconds = this.limiter.take(limits);
    if (seconds > 0) throw new TooManyAttemptsException(seconds);
  }
}
