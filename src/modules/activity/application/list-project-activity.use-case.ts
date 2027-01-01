import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { ActivityLogsRepository } from '../persistence/activity-logs.repository.js';
import type { ActivityEntry } from './activity.types.js';

/** For `projects`, which has the route and decides who can read it. */
@Injectable()
export class ListProjectActivityUseCase {
  constructor(private readonly activityLogs: ActivityLogsRepository) {}

  execute(
    organizationId: string,
    projectId: string,
    page: PageRequest,
  ): Promise<Page<ActivityEntry>> {
    return this.activityLogs.listForProject(organizationId, projectId, page);
  }
}
