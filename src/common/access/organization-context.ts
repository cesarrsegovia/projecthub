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
 * For guards that run after the organization guard; handlers use
 * `@CurrentOrganization()`. Fails if that guard has not set it.
 */
export function getOrganizationContext(request: object): OrganizationContext {
  const organization = organizationContexts.get(request);
  if (organization === undefined) {
    throw new Error(
      'The request has no organization context: its route has no :organizationId, or the organization guard has not run',
    );
  }
  return organization;
}

/**
 * The `OrganizationContext` of the request. Only for routes with
 * `:organizationId`.
 */
export const CurrentOrganization = createParamDecorator(
  (_data: unknown, context): OrganizationContext =>
    getOrganizationContext(context.switchToHttp().getRequest<Request>()),
);
