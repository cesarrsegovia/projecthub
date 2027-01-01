import { Injectable } from '@nestjs/common';
import type { OrganizationRole } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { OrganizationAccessService } from '../../organizations/index.js';
import { controlsEveryProject } from '../domain/project-access.js';
import { ProjectMembershipsRepository } from '../persistence/project-memberships.repository.js';
import { ProjectsRepository } from '../persistence/projects.repository.js';
import { assertDatesInOrder } from './project-dates.js';
import type {
  AccessibleProject,
  EditableProject,
  NewProject,
} from './projects.types.js';

/** Also used by the route, so that both checks ask for the same. */
export const CREATE_PROJECT_ROLES: readonly OrganizationRole[] = [
  'OWNER',
  'ADMIN',
  'PROJECT_MANAGER',
];

const CREATOR_ROLE = 'LEAD';

@Injectable()
export class CreateProjectUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly organizations: OrganizationAccessService,
    private readonly projects: ProjectsRepository,
    private readonly memberships: ProjectMembershipsRepository,
    private readonly activity: ActivityService,
  ) {}

  async execute(
    organizationId: string,
    userId: string,
    {
      name,
      description = null,
      visibility = 'PRIVATE',
      status = 'PLANNED',
      startDate = null,
      dueDate = null,
    }: NewProject,
  ): Promise<AccessibleProject> {
    const newProject: EditableProject = {
      name,
      description,
      visibility,
      status,
      startDate,
      dueDate,
    };
    assertDatesInOrder(newProject);

    return this.transactions.run(async (manager) => {
      const { role } = await this.organizations.lock(
        manager,
        organizationId,
        userId,
        { mode: 'shared', roles: CREATE_PROJECT_ROLES },
      );
      const project = await this.projects.insert(
        manager,
        organizationId,
        userId,
        newProject,
      );
      await this.memberships.insert(
        manager,
        organizationId,
        project.id,
        userId,
        CREATOR_ROLE,
      );
      await this.activity.record(manager, {
        organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'project.created',
        resourceType: 'project',
        resourceId: project.id,
      });
      return {
        ...project,
        access: controlsEveryProject(role) ? 'FULL' : CREATOR_ROLE,
      };
    });
  }
}
