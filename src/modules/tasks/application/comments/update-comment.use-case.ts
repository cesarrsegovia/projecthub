import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { insufficientProjectRoleException } from '../../../projects/index.js';
import { CommentsRepository } from '../../persistence/comments.repository.js';
import { CommentAccessService } from './comment-access.service.js';
import { addAuthor } from './comment-authors.js';
import type { CommentDetails } from './comments.types.js';
import { PeopleService } from '../people.service.js';
import type { TaskIds } from '../tasks.types.js';

@Injectable()
export class UpdateCommentUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: CommentAccessService,
    private readonly comments: CommentsRepository,
    private readonly people: PeopleService,
    private readonly activity: ActivityService,
  ) {}

  execute(
    ids: TaskIds,
    commentId: string,
    userId: string,
    content: string,
  ): Promise<CommentDetails> {
    return this.transactions.run(async (manager) => {
      const { project, comment } = await this.access.lock(manager, {
        ...ids,
        commentId,
        userId,
        action: 'comment.edit_own',
      });
      if (comment.authorUserId !== userId) {
        // No role lets someone edit it, so there is no action to ask about.
        throw insufficientProjectRoleException();
      }
      if (comment.content === content) {
        return addAuthor(this.people, comment, manager);
      }
      const updated = await this.comments.update(
        manager,
        ids.organizationId,
        comment.id,
        content,
      );
      await this.activity.record(manager, {
        organizationId: ids.organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'comment.updated',
        resourceType: 'comment',
        resourceId: comment.id,
        metadata: { taskId: comment.taskId },
      });
      return addAuthor(this.people, updated, manager);
    });
  }
}
