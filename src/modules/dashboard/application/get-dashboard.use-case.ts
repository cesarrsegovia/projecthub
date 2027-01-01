import { Injectable } from '@nestjs/common';
import type { OrganizationContext } from '../../../common/access/index.js';
import {
  ProjectAccessService,
  type ProjectStatus,
} from '../../projects/index.js';
import { DashboardRepository } from '../persistence/dashboard.repository.js';
import type { Dashboard, TaskCounts } from './dashboard.types.js';
import { TodayService } from './today.service.js';

export interface DashboardRequest {
  /** As the organization guard resolved it. */
  readonly organization: OrganizationContext;
  readonly userId: string;
  /** An IANA name. */
  readonly timeZone: string;
}

@Injectable()
export class GetDashboardUseCase {
  constructor(
    private readonly access: ProjectAccessService,
    private readonly dashboard: DashboardRepository,
    private readonly today: TodayService,
  ) {}

  async execute({
    organization,
    userId,
    timeZone,
  }: DashboardRequest): Promise<Dashboard> {
    const today = await this.today.get(timeZone);
    const projects = await this.access.listAll({
      organization,
      userId,
      archived: false,
    });
    const counts = await this.dashboard.countTasksByProject(
      organization.organizationId,
      projects.map(({ id }) => id),
      today,
    );

    const countProjects = (wanted: ProjectStatus) =>
      projects.filter(({ status }) => status === wanted).length;
    const sumTasks = (field: keyof TaskCounts) =>
      [...counts.values()].reduce((sum, count) => sum + count[field], 0);
    return {
      today,
      projects: {
        total: projects.length,
        planned: countProjects('PLANNED'),
        active: countProjects('ACTIVE'),
        completed: countProjects('COMPLETED'),
      },
      tasks: {
        pending: sumTasks('pending'),
        overdue: sumTasks('overdue'),
        completed: sumTasks('completed'),
      },
    };
  }
}
