import { HttpException, HttpStatus } from '@nestjs/common';
import { withReason } from './reason';

export class TooManyAttemptsException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    const minutes = Math.ceil(retryAfterSeconds / 60);
    super(
      withReason('identity.tooManyAttempts', `Too many attempts. Try again in ${minutes} min.`, {
        minutes,
      }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
