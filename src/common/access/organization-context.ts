import { createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import type { OrganizationRole } from './organization-role.js';

/** The organization of the route, and the role in it of whoever calls. */
export interface OrganizationContext {
  readonly organizationId: string;
  readonly role: OrganizationRole;
}

const organizationContexts = new WeakMap<object, OrganizationContext>();

/** Called by the organization guard. */
export function setOrganizationContext(
  request: Request,
  organization: OrganizationContext,
): void {
  organizationContexts.set(request, organization);
}

/**
 * The `OrganizationContext` of the request. Only for routes with
 * `:organizationId`.
 */
export const CurrentOrganization = createParamDecorator(
  (_data: unknown, context): OrganizationContext => {
    const organization = organizationContexts.get(
      context.switchToHttp().getRequest<Request>(),
    );
    if (organization === undefined) {
      throw new Error('The route has no :organizationId');
    }
    return organization;
  },
);
