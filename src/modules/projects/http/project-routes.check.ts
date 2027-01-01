import {
  Injectable,
  RequestMethod,
  type OnModuleInit,
  type Type,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ORGANIZATION_ID_PARAM } from '../../../common/access/index.js';
import type { ProjectAction } from '../domain/project-access.js';
import { PROJECT_ACTION_KEY, PROJECT_ID_PARAM } from './project.guard.js';

const HAS_ORGANIZATION_ID = new RegExp(`:${ORGANIZATION_ID_PARAM}(?!\\w)`);
const HAS_PROJECT_ID = new RegExp(`:${PROJECT_ID_PARAM}(?!\\w)`);
const READ_METHODS: readonly RequestMethod[] = [
  RequestMethod.GET,
  RequestMethod.HEAD,
  RequestMethod.OPTIONS,
];

type Handler = (...args: unknown[]) => unknown;

/**
 * The application does not start if a route of any module has `:projectId` and
 * does not declare its action, or declares one that would not protect it.
 *
 * It reads the paths of the decorators, so it does not see a prefix added with
 * `RouterModule`, which is not allowed for these routes: write the whole path
 * in `@Controller()`. The tests, which read the routes of Express, do see it.
 */
@Injectable()
export class ProjectRoutesCheck implements OnModuleInit {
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
      const problem =
        handler === undefined
          ? undefined
          : this.findProblem(controller, handler);
      if (problem !== undefined) {
        throw new Error(`${controller.name}.${name} ${problem}`);
      }
    }
  }

  private findProblem(controller: Type, handler: Handler): string | undefined {
    const method = this.reflector.get<RequestMethod | undefined>(
      METHOD_METADATA,
      handler,
    );
    if (method === undefined) {
      // Not a route.
      return undefined;
    }
    const paths = this.readPaths(controller).flatMap((prefix) =>
      this.readPaths(handler).map((path) => `${prefix}/${path}`),
    );
    const action = this.reflector.get<ProjectAction | undefined>(
      PROJECT_ACTION_KEY,
      handler,
    );
    if (action === undefined) {
      return paths.some((path) => HAS_PROJECT_ID.test(path))
        ? `has :${PROJECT_ID_PARAM}, but no @AuthorizeProject()`
        : undefined;
    }
    if (
      !paths.every(
        (path) => HAS_ORGANIZATION_ID.test(path) && HAS_PROJECT_ID.test(path),
      )
    ) {
      return `has @AuthorizeProject(), but its route has no :${ORGANIZATION_ID_PARAM} or no :${PROJECT_ID_PARAM}`;
    }
    if (action === 'project.view' && !READ_METHODS.includes(method)) {
      return 'writes, but only asks for project.view';
    }
    return undefined;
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
