import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { ProjectsRepository } from '../persistence/projects.repository.js';
import { ProjectAccessService } from './project-access.service.js';
import { assertDatesInOrder } from './project-dates.js';
import type {
  AccessibleProject,
  EditableProject,
  ProjectChanges,
} from './projects.types.js';

const EDITABLE_FIELDS: ReadonlyArray<keyof EditableProject> = [
  'name',
  'description',
  'visibility',
  'status',
  'startDate',
  'dueDate',
];

@Injectable()
export class UpdateProjectUseCase {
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
    changes: ProjectChanges,
  ): Promise<AccessibleProject> {
    return this.transactions.run(async (manager) => {
      const project = await this.access.lock(manager, {
        organizationId,
        projectId,
        userId,
        action: 'project.update',
      });
      const changedFields = EDITABLE_FIELDS.filter(
        (field) =>
          changes[field] !== undefined && changes[field] !== project[field],
      );
      if (changedFields.length === 0) {
        return project;
      }
      const changesVisibility = changedFields.includes('visibility');
      if (changesVisibility) {
        this.access.assertAllowed(project, 'project.change_visibility');
      }

      const { name, description, visibility, status, startDate, dueDate } =
        changes;
      const edited: EditableProject = {
        name: name ?? project.name,
        // `null` is a value: it clears the field.
        description:
          description === undefined ? project.description : description,
        visibility: visibility ?? project.visibility,
        status: status ?? project.status,
        startDate: startDate === undefined ? project.startDate : startDate,
        dueDate: dueDate === undefined ? project.dueDate : dueDate,
      };
      assertDatesInOrder(edited);
      const updated = await this.projects.update(
        manager,
        organizationId,
        project.id,
        edited,
      );

      const fact = {
        organizationId,
        projectId: project.id,
        actorUserId: userId,
        resourceType: 'project',
        resourceId: project.id,
      };
      const otherFields = changedFields.filter(
        (field) => field !== 'visibility',
      );
      if (otherFields.length > 0) {
        await this.activity.record(manager, {
          ...fact,
          action: 'project.updated',
          // Which ones, not their content.
          metadata: { fields: otherFields },
        });
      }
      if (changesVisibility) {
        await this.activity.record(manager, {
          ...fact,
          action: 'project.visibility_changed',
          metadata: { from: project.visibility, to: updated.visibility },
        });
      }
      return { ...updated, access: project.access };
    });
  }
}
