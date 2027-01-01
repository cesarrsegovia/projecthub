import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { ProjectAction } from '../domain/project-access.js';
import { PROJECT_ACTION_KEY, ProjectGuard } from './project.guard.js';

/**
 * Every route with `:projectId` declares with it what it does in the project,
 * method by method: only whoever can do that gets in. The application does not
 * start if one of them lacks it. The module of the route only has to import
 * `ProjectsModule`.
 */
export function AuthorizeProject(action: ProjectAction): MethodDecorator {
  return applyDecorators(
    SetMetadata(PROJECT_ACTION_KEY, action),
    UseGuards(ProjectGuard),
  );
}
