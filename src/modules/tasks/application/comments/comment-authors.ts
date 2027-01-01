import type { EntityManager } from 'typeorm';
import type { CommentDetails, CommentRecord } from './comments.types.js';
import { getPerson, type PeopleService } from '../people.service.js';

/**
 * Keeps the order, with one query for all of them. Inside a transaction, pass
 * its `manager`.
 */
export async function addAuthors(
  people: PeopleService,
  comments: readonly CommentRecord[],
  manager?: EntityManager,
): Promise<CommentDetails[]> {
  const authors = await people.find(
    comments.map(({ authorUserId }) => authorUserId),
    manager,
  );
  return comments.map(({ authorUserId, ...comment }) => ({
    ...comment,
    author: getPerson(authors, authorUserId),
  }));
}

/** `addAuthors()` for only one. */
export async function addAuthor(
  people: PeopleService,
  { authorUserId, ...comment }: CommentRecord,
  manager: EntityManager,
): Promise<CommentDetails> {
  return { ...comment, author: await people.findOne(authorUserId, manager) };
}
