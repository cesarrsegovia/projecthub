import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../../common/pagination/index.js';
import { CommentsRepository } from '../../persistence/comments.repository.js';
import { addAuthors } from './comment-authors.js';
import type { CommentDetails } from './comments.types.js';
import { PeopleService } from '../people.service.js';
import { TaskAccessService } from '../task-access.service.js';
import type { TaskIds } from '../tasks.types.js';

@Injectable()
export class ListCommentsUseCase {
  constructor(
    private readonly access: TaskAccessService,
    private readonly comments: CommentsRepository,
    private readonly people: PeopleService,
  ) {}

  async execute(
    ids: TaskIds,
    page: PageRequest,
  ): Promise<Page<CommentDetails>> {
    const task = await this.access.find(ids);
    const { items, nextCursor } = await this.comments.list(
      ids.organizationId,
      task.id,
      page,
    );
    return { items: await addAuthors(this.people, items), nextCursor };
  }
}
