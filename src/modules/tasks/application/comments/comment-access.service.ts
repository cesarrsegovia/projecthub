import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type { AccessibleProject } from '../../../projects/index.js';
import { CommentsRepository } from '../../persistence/comments.repository.js';
import { commentNotFoundException } from './comment.exceptions.js';
import type { CommentIds, CommentRecord } from './comments.types.js';
import { TaskAccessService } from '../task-access.service.js';

export interface CommentLockRequest extends CommentIds {
  readonly userId: string;
  readonly action: 'comment.edit_own' | 'comment.delete_own';
}

export interface LockedComment {
  readonly project: AccessibleProject;
  readonly comment: CommentRecord;
}

@Injectable()
export class CommentAccessService {
  constructor(
    private readonly tasks: TaskAccessService,
    private readonly comments: CommentsRepository,
  ) {}

  /**
   * The first thing that a transaction does to change or delete a comment. It
   * locks the organization, the project and the task as shared, and the comment
   * as exclusive (ADR-0006), and answers the errors of each one in that order.
   * It does not check the author: the caller does.
   */
  async lock(
    manager: EntityManager,
    { commentId, ...request }: CommentLockRequest,
  ): Promise<LockedComment> {
    const { project, task } = await this.tasks.lock(manager, request);
    if (!isUUID(commentId, 'loose')) {
      throw commentNotFoundException();
    }
    const { organizationId } = request;
    await this.comments.lock(manager, organizationId, task.id, commentId);
    // In another statement, which sees what was saved while waiting.
    const comment = await this.comments.find(
      manager,
      organizationId,
      task.id,
      commentId,
    );
    if (comment === undefined) {
      throw commentNotFoundException();
    }
    return { project, comment };
  }
}
