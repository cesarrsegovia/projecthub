import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { OrganizationMembersService } from '../../organizations/index.js';
import type { Person, TaskPeopleIds, WithPeople } from './tasks.types.js';

/**
 * The names to show in tasks and comments. Their emails stay out of the
 * responses.
 */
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

  /** `find()` for only one, who must exist. */
  async findOne(userId: string, manager?: EntityManager): Promise<Person> {
    return getPerson(await this.find([userId], manager), userId);
  }

  /** Who created each task and its assignees. Keeps the order. */
  async addPeople<T extends TaskPeopleIds>(
    tasks: readonly T[],
    manager?: EntityManager,
  ): Promise<Array<WithPeople<T>>> {
    const people = await this.find(tasks.flatMap(peopleIdsOf), manager);
    return tasks.map((task) => addPeople(task, people));
  }

  /** `addPeople()` for only one. */
  async addPeopleToOne<T extends TaskPeopleIds>(
    task: T,
    manager?: EntityManager,
  ): Promise<WithPeople<T>> {
    return addPeople(task, await this.find(peopleIdsOf(task), manager));
  }
}

/** Everyone that `addPeople()` needs. */
export function peopleIdsOf({
  createdByUserId,
  assigneeUserIds,
}: TaskPeopleIds): string[] {
  return [createdByUserId, ...assigneeUserIds];
}

export function addPeople<T extends TaskPeopleIds>(
  { createdByUserId, assigneeUserIds, ...task }: T,
  people: ReadonlyMap<string, Person>,
): WithPeople<T> {
  return {
    ...task,
    createdBy: getPerson(people, createdByUserId),
    assignees: assigneeUserIds.map((userId) => getPerson(people, userId)),
  };
}

/** For the ids that a task or a comment saves. */
export function getPerson(
  people: ReadonlyMap<string, Person>,
  userId: string,
): Person {
  const person = people.get(userId);
  // The foreign keys do not allow it.
  if (person === undefined) {
    throw new Error('A person of a task or a comment has no user');
  }
  return person;
}
