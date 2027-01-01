import { Injectable } from '@nestjs/common';
import { PeopleService } from './people.service.js';
import { TaskAccessService } from './task-access.service.js';
import type { TaskDetails, TaskIds } from './tasks.types.js';

@Injectable()
export class GetTaskUseCase {
  constructor(
    private readonly access: TaskAccessService,
    private readonly people: PeopleService,
  ) {}

  async execute(ids: TaskIds): Promise<TaskDetails> {
    return this.people.addPeopleToOne(await this.access.find(ids));
  }
}
