import { Injectable } from '@nestjs/common';
import type { Page } from '../../../common/pagination/index.js';
import {
  TasksRepository,
  type TasksQuery,
} from '../persistence/tasks.repository.js';
import { PeopleService } from './people.service.js';
import type { TaskSummary } from './tasks.types.js';

@Injectable()
export class ListTasksUseCase {
  constructor(
    private readonly tasks: TasksRepository,
    private readonly people: PeopleService,
  ) {}

  async execute(query: TasksQuery): Promise<Page<TaskSummary>> {
    const { items, nextCursor } = await this.tasks.list(query);
    return { items: await this.people.addCreators(items), nextCursor };
  }
}
