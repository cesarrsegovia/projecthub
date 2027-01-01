import { Injectable } from '@nestjs/common';
import { TASK_STATUSES } from '../domain/task-attributes.js';
import { TasksRepository } from '../persistence/tasks.repository.js';
import { addCreator, PeopleService } from './people.service.js';
import type { Board } from './tasks.types.js';

export const BOARD_COLUMN_LIMIT = 20;

@Injectable()
export class GetBoardUseCase {
  constructor(
    private readonly tasks: TasksRepository,
    private readonly people: PeopleService,
  ) {}

  async execute(organizationId: string, projectId: string): Promise<Board> {
    const found = await this.tasks.listFirstByStatus(
      organizationId,
      projectId,
      BOARD_COLUMN_LIMIT,
    );
    const people = await this.people.find(
      found.flatMap(({ items }) =>
        items.map(({ createdByUserId }) => createdByUserId),
      ),
    );
    const columns = TASK_STATUSES.map((status) => {
      const column = found.find((candidate) => candidate.status === status);
      return column === undefined
        ? { status, total: 0, items: [], nextCursor: null }
        : {
            ...column,
            items: column.items.map((task) => addCreator(task, people)),
          };
    });
    return { columns };
  }
}
