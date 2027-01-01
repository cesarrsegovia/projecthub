import { SetMetadata } from '@nestjs/common';
import type { OrganizationRole } from './organization-role.js';

/** The organization guard acts on every route that has this parameter. */
export const ORGANIZATION_ID_PARAM = 'organizationId';

export const ORGANIZATION_ROLES_KEY = 'access:organizationRoles';
export const ALLOWS_ARCHIVED_ORGANIZATION_KEY =
  'access:allowsArchivedOrganization';

/**
 * Only these roles can use the route. Without it, being a member is enough. The
 * application does not start if the route has no `:organizationId`.
 */
export const OrganizationRoles = (...roles: OrganizationRole[]) =>
  SetMetadata(ORGANIZATION_ROLES_KEY, roles);

/**
 * Lets a route write while the organization is archived. Only to restore it or
 * to leave it.
 */
export const AllowArchivedOrganization = () =>
  SetMetadata(ALLOWS_ARCHIVED_ORGANIZATION_KEY, true);
