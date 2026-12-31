import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { ActivityLogsRepository } from '../persistence/activity-logs.repository.js';
import type { ActivityEntry } from './activity.types.js';

@Injectable()
export class ListOrganizationActivityUseCase {
  constructor(private readonly activityLogs: ActivityLogsRepository) {}

  execute(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<ActivityEntry>> {
    return this.activityLogs.listForOrganization(organizationId, page);
  }
}
