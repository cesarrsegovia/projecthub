import { createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import type { AccessibleProject } from '../application/projects.types.js';

const projects = new WeakMap<object, AccessibleProject>();

/** Called by the project guard. */
export function setCurrentProject(
  request: Request,
  project: AccessibleProject,
): void {
  projects.set(request, project);
}

/**
 * The `AccessibleProject` of the route, as the guard read it. Enough to read;
 * to write, use what `ProjectAccessService.lock()` returns. Only for routes
 * with `@AuthorizeProject()`.
 */
export const CurrentProject = createParamDecorator(
  (_data: unknown, context): AccessibleProject => {
    const project = projects.get(context.switchToHttp().getRequest<Request>());
    if (project === undefined) {
      throw new Error('The route has no @AuthorizeProject()');
    }
    return project;
  },
);
