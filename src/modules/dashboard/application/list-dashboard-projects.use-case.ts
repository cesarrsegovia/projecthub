import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { ProjectAccessService } from '../../projects/index.js';
import { DashboardRepository } from '../persistence/dashboard.repository.js';
import type { DashboardProject } from './dashboard.types.js';
import type { DashboardRequest } from './get-dashboard.use-case.js';
import { TodayService } from './today.service.js';

export interface DashboardProjectsRequest extends DashboardRequest {
  readonly page: PageRequest;
}

@Injectable()
export class ListDashboardProjectsUseCase {
  constructor(
    private readonly access: ProjectAccessService,
    private readonly dashboard: DashboardRepository,
    private readonly today: TodayService,
  ) {}

  async execute({
    organization,
    userId,
    timeZone,
    page,
  }: DashboardProjectsRequest): Promise<Page<DashboardProject>> {
    const today = await this.today.get(timeZone);
    const { items, nextCursor } = await this.access.list({
      organization,
      userId,
      archived: false,
      page,
    });
    const counts = await this.dashboard.countTasksByProject(
      organization.organizationId,
      items.map(({ id }) => id),
      today,
    );
    return {
      items: items.map(({ id, name, status, dueDate }) => ({
        id,
        name,
        status,
        dueDate,
        tasks: counts.get(id) ?? { pending: 0, overdue: 0, completed: 0 },
      })),
      nextCursor,
    };
  }
}
