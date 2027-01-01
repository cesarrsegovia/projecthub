import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { DashboardRepository } from '../persistence/dashboard.repository.js';
import type { MyTask } from './dashboard.types.js';
import { TodayService } from './today.service.js';

export interface MyTasksRequest {
  readonly organizationId: string;
  readonly userId: string;
  /** An IANA name. */
  readonly timeZone: string;
  readonly page: PageRequest;
}

@Injectable()
export class ListMyTasksUseCase {
  constructor(
    private readonly dashboard: DashboardRepository,
    private readonly today: TodayService,
  ) {}

  async execute({
    organizationId,
    userId,
    timeZone,
    page,
  }: MyTasksRequest): Promise<Page<MyTask>> {
    return this.dashboard.listOpenTasksAssignedTo({
      organizationId,
      userId,
      today: await this.today.get(timeZone),
      page,
    });
  }
}
