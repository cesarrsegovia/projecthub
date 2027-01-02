import { randomUUID } from 'node:crypto';

/** The name of every deleted account, next to the tasks and comments it left. */
export const ANONYMOUS_NAME = {
  firstName: 'Usuario',
  lastName: 'eliminado',
} as const;

/**
 * At random, not with the id of the user: others know it, and could register
 * the address beforehand so that the account could not be deleted.
 */
export function createAnonymousEmail(): string {
  return `deleted-${randomUUID()}@deleted.invalid`;
}
