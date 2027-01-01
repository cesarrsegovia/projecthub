import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  getAuthenticatedUser,
  getOrganizationContext,
} from '../../../common/access/index.js';
import { ProjectAccessService } from '../application/project-access.service.js';
import type { ProjectAction } from '../domain/project-access.js';
import { setCurrentProject } from './project-context.js';

export const PROJECT_ID_PARAM = 'projectId';
export const PROJECT_ACTION_KEY = 'projects:action';

/**
 * Added by `@AuthorizeProject()`: do not use it on its own. It runs after the
 * global guards and before the body is validated, so that whoever cannot see the
 * project learns nothing from the validation. It decides with what it reads
 * now: the use cases that write check it again with
 * `ProjectAccessService.lock()`.
 */
@Injectable()
export class ProjectGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: ProjectAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.get<ProjectAction | undefined>(
      PROJECT_ACTION_KEY,
      context.getHandler(),
    );
    const request = context.switchToHttp().getRequest<Request>();
    const projectId = request.params[PROJECT_ID_PARAM];
    if (action === undefined || projectId === undefined) {
      throw new Error('ProjectGuard needs @AuthorizeProject() and :projectId');
    }

    setCurrentProject(
      request,
      await this.access.check({
        organization: getOrganizationContext(request),
        projectId: String(projectId),
        userId: getAuthenticatedUser(request).userId,
        action,
      }),
    );
    return true;
  }
}
