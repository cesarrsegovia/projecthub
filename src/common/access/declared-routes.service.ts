import { Injectable, type RequestMethod, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';

type Handler = (...args: unknown[]) => unknown;

/** A method of a controller with `@Get()`, `@Post()`, etc. */
export interface DeclaredRoute {
  /** `TasksController.create`, for the messages. */
  readonly name: string;
  readonly controller: Type;
  readonly handler: Handler;
  readonly method: RequestMethod;
  /** Several with `@Get(['a', 'b'])`. */
  readonly paths: readonly string[];
}

/**
 * The routes of every module as their decorators declare them, for the checks
 * made when the application starts. It does not see a prefix added with
 * `RouterModule`.
 */
@Injectable()
export class DeclaredRoutesService {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  list(): DeclaredRoute[] {
    return this.discovery
      .getControllers()
      .flatMap(({ metatype }) =>
        typeof metatype === 'function'
          ? this.listOfController(metatype as Type)
          : [],
      );
  }

  private listOfController(controller: Type): DeclaredRoute[] {
    const prototype = controller.prototype as Record<string, Handler>;
    return this.scanner.getAllMethodNames(prototype).flatMap((name) => {
      const handler = prototype[name];
      const method =
        handler === undefined
          ? undefined
          : this.reflector.get<RequestMethod | undefined>(
              METHOD_METADATA,
              handler,
            );
      if (handler === undefined || method === undefined) {
        return [];
      }
      const paths = this.readPaths(controller).flatMap((prefix) =>
        this.readPaths(handler).map((path) => `${prefix}/${path}`),
      );
      return [
        {
          name: `${controller.name}.${name}`,
          controller,
          handler,
          method,
          paths,
        },
      ];
    });
  }

  private readPaths(target: Type | Handler): string[] {
    return [
      this.reflector.get<string | string[] | undefined>(
        PATH_METADATA,
        target,
      ) ?? '',
    ].flat();
  }
}

/** Whether the path has `:parameter`, not one whose name only begins the same. */
export function hasPathParameter(path: string, parameter: string): boolean {
  return new RegExp(`:${parameter}(?!\\w)`).test(path);
}
