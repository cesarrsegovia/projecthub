import type { UserSummary } from '../../modules/identity/index.js';

export function userLabel(user: UserSummary): string {
  return user.id;
}
