import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { OrganizationMembersService } from '../../organizations/index.js';
import type { Person, WithCreator } from './tasks.types.js';

/** The names to show in tasks. Their emails stay out of the responses. */
@Injectable()
export class PeopleService {
  constructor(private readonly members: OrganizationMembersService) {}

  /**
   * By their id, with one query: call it once for each response. Inside a
   * transaction, pass its `manager`.
   */
  async find(
    userIds: readonly string[],
    manager?: EntityManager,
  ): Promise<ReadonlyMap<string, Person>> {
    const profiles = await this.members.findProfiles(
      [...new Set(userIds)],
      manager,
    );
    return new Map(
      profiles.map(({ userId, firstName, lastName }) => [
        userId,
        { userId, firstName, lastName },
      ]),
    );
  }

  /** Keeps the order. */
  async addCreators<T extends { readonly createdByUserId: string }>(
    tasks: readonly T[],
    manager?: EntityManager,
  ): Promise<Array<WithCreator<T>>> {
    const people = await this.find(
      tasks.map(({ createdByUserId }) => createdByUserId),
      manager,
    );
    return tasks.map((task) => addCreator(task, people));
  }

  /** `addCreators()` for only one. */
  async addCreator<T extends { readonly createdByUserId: string }>(
    task: T,
    manager?: EntityManager,
  ): Promise<WithCreator<T>> {
    return addCreator(task, await this.find([task.createdByUserId], manager));
  }
}

export function addCreator<T extends { readonly createdByUserId: string }>(
  { createdByUserId, ...task }: T,
  people: ReadonlyMap<string, Person>,
): WithCreator<T> {
  const createdBy = people.get(createdByUserId);
  // The foreign keys do not allow it.
  if (createdBy === undefined) {
    throw new Error('A task has no creator');
  }
  return { ...task, createdBy };
}
