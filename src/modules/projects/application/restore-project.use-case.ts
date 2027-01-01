import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { ProjectsRepository } from '../persistence/projects.repository.js';
import { ProjectAccessService } from './project-access.service.js';
import { projectNotArchivedException } from './project.exceptions.js';
import type { AccessibleProject } from './projects.types.js';

@Injectable()
export class RestoreProjectUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: ProjectAccessService,
    private readonly projects: ProjectsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(
    organizationId: string,
    projectId: string,
    userId: string,
  ): Promise<AccessibleProject> {
    return this.transactions.run(async (manager) => {
      const project = await this.access.lock(manager, {
        organizationId,
        projectId,
        userId,
        action: 'project.restore',
      });
      if (project.archivedAt === null) {
        throw projectNotArchivedException();
      }
      const restored = await this.projects.setArchived(
        manager,
        organizationId,
        project.id,
        false,
      );
      await this.activity.record(manager, {
        organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'project.restored',
        resourceType: 'project',
        resourceId: project.id,
      });
      return { ...restored, access: project.access };
    });
  }
}
