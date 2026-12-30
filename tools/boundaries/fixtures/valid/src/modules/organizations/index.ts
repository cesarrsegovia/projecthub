import { recordActivity } from '../activity/index.js';
import {
  isActiveUser,
  type IdentityPublicContract,
} from '../identity/index.js';

export interface OrganizationSummary {
  readonly id: string;
  readonly ownerActive: boolean;
}

export function createOrganizationSummary(
  id: string,
  owner: IdentityPublicContract,
): OrganizationSummary {
  recordActivity('organization.created');
  return { id, ownerActive: isActiveUser(owner) };
}
