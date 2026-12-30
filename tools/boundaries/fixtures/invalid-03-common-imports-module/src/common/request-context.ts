import type { UserSummary } from '../modules/identity/index.js';

export interface RequestContext {
  readonly user: UserSummary;
}
