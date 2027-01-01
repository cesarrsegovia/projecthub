import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { CommentsRepository } from '../../persistence/comments.repository.js';
import { addAuthor } from './comment-authors.js';
import type { CommentDetails } from './comments.types.js';
import { PeopleService } from '../people.service.js';
import { TaskAccessService } from '../task-access.service.js';
import type { TaskIds } from '../tasks.types.js';

@Injectable()
export class CreateCommentUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: TaskAccessService,
    private readonly comments: CommentsRepository,
    private readonly people: PeopleService,
    private readonly activity: ActivityService,
  ) {}

  execute(
    ids: TaskIds,
    userId: string,
    content: string,
  ): Promise<CommentDetails> {
    return this.transactions.run(async (manager) => {
      const { project, task } = await this.access.lock(manager, {
        ...ids,
        userId,
        action: 'comment.create',
      });
      const comment = await this.comments.insert(
        manager,
        ids.organizationId,
        task.id,
        userId,
        content,
      );
      await this.activity.record(manager, {
        organizationId: ids.organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'comment.created',
        resourceType: 'comment',
        resourceId: comment.id,
        metadata: { taskId: task.id },
      });
      return addAuthor(this.people, comment, manager);
    });
  }
}
