import { Injectable, type OnModuleInit, type Type } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import {
  ALLOWS_ARCHIVED_ORGANIZATION_KEY,
  ORGANIZATION_ID_PARAM,
  ORGANIZATION_ROLES_KEY,
} from './organization-route.decorators.js';

const HAS_ORGANIZATION_ID = new RegExp(`:${ORGANIZATION_ID_PARAM}(?!\\w)`);

type Handler = (...args: unknown[]) => unknown;

/**
 * The organization guard ignores the routes without `:organizationId`, so a
 * decorator that restricts one of them would have no effect. The application
 * does not start instead.
 */
@Injectable()
export class OrganizationRoutesCheck implements OnModuleInit {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onModuleInit(): void {
    for (const { metatype } of this.discovery.getControllers()) {
      if (typeof metatype === 'function') {
        this.checkController(metatype as Type);
      }
    }
  }

  private checkController(controller: Type): void {
    const prototype = controller.prototype as Record<string, Handler>;
    for (const name of this.scanner.getAllMethodNames(prototype)) {
      const handler = prototype[name];
      if (
        handler !== undefined &&
        this.isRoute(handler) &&
        this.hasOrganizationDecorator(controller, handler) &&
        !this.everyPathHasOrganizationId(controller, handler)
      ) {
        throw new Error(
          `${controller.name}.${name} has an organization decorator, but its route has no :${ORGANIZATION_ID_PARAM}`,
        );
      }
    }
  }

  private isRoute(handler: Handler): boolean {
    return this.reflector.get<unknown>(PATH_METADATA, handler) !== undefined;
  }

  private hasOrganizationDecorator(
    controller: Type,
    handler: Handler,
  ): boolean {
    return [ORGANIZATION_ROLES_KEY, ALLOWS_ARCHIVED_ORGANIZATION_KEY].some(
      (key) =>
        this.reflector.getAllAndOverride<unknown>(key, [
          handler,
          controller,
        ]) !== undefined,
    );
  }

  private everyPathHasOrganizationId(
    controller: Type,
    handler: Handler,
  ): boolean {
    return this.readPaths(controller).every((prefix) =>
      this.readPaths(handler).every((path) =>
        HAS_ORGANIZATION_ID.test(`${prefix}/${path}`),
      ),
    );
  }

  /** `@Get(['a', 'b'])` declares several paths. */
  private readPaths(target: Type | Handler): string[] {
    return [
      this.reflector.get<string | string[] | undefined>(
        PATH_METADATA,
        target,
      ) ?? '',
    ].flat();
  }
}
