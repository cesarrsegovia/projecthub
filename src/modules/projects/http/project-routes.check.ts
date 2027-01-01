import { Injectable, RequestMethod, type OnModuleInit } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  DeclaredRoutesService,
  hasPathParameter,
  ORGANIZATION_ID_PARAM,
  type DeclaredRoute,
} from '../../../common/access/index.js';
import type { ProjectAction } from '../domain/project-access.js';
import { PROJECT_ACTION_KEY, PROJECT_ID_PARAM } from './project.guard.js';

const READ_METHODS: readonly RequestMethod[] = [
  RequestMethod.GET,
  RequestMethod.HEAD,
  RequestMethod.OPTIONS,
];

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
    private readonly routes: DeclaredRoutesService,
    private readonly reflector: Reflector,
  ) {}

  onModuleInit(): void {
    for (const route of this.routes.list()) {
      const problem = this.findProblem(route);
      if (problem !== undefined) {
        throw new Error(`${route.name} ${problem}`);
      }
    }
  }

  private findProblem({
    handler,
    method,
    paths,
  }: DeclaredRoute): string | undefined {
    const action = this.reflector.get<ProjectAction | undefined>(
      PROJECT_ACTION_KEY,
      handler,
    );
    if (action === undefined) {
      return paths.some((path) => hasPathParameter(path, PROJECT_ID_PARAM))
        ? `has :${PROJECT_ID_PARAM}, but no @AuthorizeProject()`
        : undefined;
    }
    if (
      !paths.every(
        (path) =>
          hasPathParameter(path, ORGANIZATION_ID_PARAM) &&
          hasPathParameter(path, PROJECT_ID_PARAM),
      )
    ) {
      return `has @AuthorizeProject(), but its route has no :${ORGANIZATION_ID_PARAM} or no :${PROJECT_ID_PARAM}`;
    }
    if (action === 'project.view' && !READ_METHODS.includes(method)) {
      return 'writes, but only asks for project.view';
    }
    return undefined;
  }
}
