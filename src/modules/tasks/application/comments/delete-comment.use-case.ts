import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { ProjectAccessService } from '../../../projects/index.js';
import { CommentsRepository } from '../../persistence/comments.repository.js';
import { CommentAccessService } from './comment-access.service.js';
import type { TaskIds } from '../tasks.types.js';

@Injectable()
export class DeleteCommentUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: CommentAccessService,
    private readonly projects: ProjectAccessService,
    private readonly comments: CommentsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(ids: TaskIds, commentId: string, userId: string): Promise<void> {
    return this.transactions.run(async (manager) => {
      const { project, comment } = await this.access.lock(manager, {
        ...ids,
        commentId,
        userId,
        action: 'comment.delete_own',
      });
      if (comment.authorUserId !== userId) {
        this.projects.assertAllowed(project, 'comment.delete_any');
      }
      await this.comments.markDeleted(manager, ids.organizationId, comment.id);
      await this.activity.record(manager, {
        organizationId: ids.organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'comment.deleted',
        resourceType: 'comment',
        resourceId: comment.id,
        metadata: { taskId: comment.taskId },
      });
    });
  }
}
