import { minutes } from '@nestjs/throttler';

/** For each route that checks the current password: each one counts apart. */
export const CURRENT_PASSWORD_RATE_LIMIT = {
  user: { limit: 5, ttl: minutes(15) },
};
