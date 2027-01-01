import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  DeclaredRoutesService,
  hasPathParameter,
  type DeclaredRoute,
} from './declared-routes.service.js';
import {
  ALLOWS_ARCHIVED_ORGANIZATION_KEY,
  ORGANIZATION_ID_PARAM,
  ORGANIZATION_ROLES_KEY,
} from './organization-route.decorators.js';

/**
 * The organization guard ignores the routes without `:organizationId`, so a
 * decorator that restricts one of them would have no effect. The application
 * does not start instead.
 */
@Injectable()
export class OrganizationRoutesCheck implements OnModuleInit {
  constructor(
    private readonly routes: DeclaredRoutesService,
    private readonly reflector: Reflector,
  ) {}

  onModuleInit(): void {
    for (const route of this.routes.list()) {
      if (
        this.hasOrganizationDecorator(route) &&
        !route.paths.every((path) =>
          hasPathParameter(path, ORGANIZATION_ID_PARAM),
        )
      ) {
        throw new Error(
          `${route.name} has an organization decorator, but its route has no :${ORGANIZATION_ID_PARAM}`,
        );
      }
    }
  }

  private hasOrganizationDecorator({
    controller,
    handler,
  }: DeclaredRoute): boolean {
    return [ORGANIZATION_ROLES_KEY, ALLOWS_ARCHIVED_ORGANIZATION_KEY].some(
      (key) =>
        this.reflector.getAllAndOverride<unknown>(key, [
          handler,
          controller,
        ]) !== undefined,
    );
  }
}
