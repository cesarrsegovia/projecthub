import type { Person, TaskIds } from '../tasks.types.js';

/** As it is saved, except what the use cases do not need. */
export interface CommentRecord {
  readonly id: string;
  readonly taskId: string;
  readonly authorUserId: string;
  readonly content: string;
  /** Whether its content changed after it was created. */
  readonly isEdited: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type CommentDetails = Omit<CommentRecord, 'authorUserId'> & {
  readonly author: Person;
};

/** Any text in `commentId`: a malformed one does not exist. */
export interface CommentIds extends TaskIds {
  readonly commentId: string;
}
