import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  ALLOWS_ARCHIVED_ORGANIZATION_KEY,
  getAuthenticatedUser,
  isSafeHttpMethod,
  ORGANIZATION_ID_PARAM,
  ORGANIZATION_ROLES_KEY,
  setOrganizationContext,
  type OrganizationRole,
} from '../../../common/access/index.js';
import { OrganizationAccessService } from '../application/organization-access.service.js';

/**
 * Acts on every route with `:organizationId`, after the session guard. It
 * decides with what it reads now: the use cases that write check it again.
 */
@Injectable()
export class OrganizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: OrganizationAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const organizationId = request.params[ORGANIZATION_ID_PARAM];
    if (organizationId === undefined) {
      return true;
    }

    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<
      OrganizationRole[] | undefined
    >(ORGANIZATION_ROLES_KEY, targets);
    const allowsArchived = this.reflector.getAllAndOverride<
      boolean | undefined
    >(ALLOWS_ARCHIVED_ORGANIZATION_KEY, targets);

    const organization = await this.access.check(
      String(organizationId),
      getAuthenticatedUser(request).userId,
      {
        roles,
        allowArchived:
          isSafeHttpMethod(request.method) || allowsArchived === true,
      },
    );
    setOrganizationContext(request, {
      organizationId: organization.id,
      role: organization.role,
    });
    return true;
  }
}
