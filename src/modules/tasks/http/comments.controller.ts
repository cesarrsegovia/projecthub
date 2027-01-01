import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { hours } from '@nestjs/throttler';
import {
  CurrentOrganization,
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  RateLimit,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import {
  AuthorizeProject,
  CurrentProject,
  INSUFFICIENT_PROJECT_ROLE,
  PROJECT_ARCHIVED,
  type AccessibleProject,
} from '../../projects/index.js';
import type { CommentDetails } from '../application/comments/comments.types.js';
import { CreateCommentUseCase } from '../application/comments/create-comment.use-case.js';
import { DeleteCommentUseCase } from '../application/comments/delete-comment.use-case.js';
import { ListCommentsUseCase } from '../application/comments/list-comments.use-case.js';
import { UpdateCommentUseCase } from '../application/comments/update-comment.use-case.js';
import { TASK_NOT_FOUND } from './api-descriptions.js';
import { CommentDto } from './dto/comment.dto.js';
import {
  CommentResponseDto,
  CommentsPageResponseDto,
} from './dto/comment.response-dto.js';

const TASK_ID_PARAM = 'taskId';
const COMMENT_ID_PARAM = 'commentId';

const NOT_OWN_COMMENT =
  'Untrusted request origin, insufficient role in the project, or a comment of someone else';
const COMMENT_NOT_FOUND =
  'The organization, the project, the task or the comment does not exist, or the user cannot see it';

@ApiTags('comments')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiParam({ name: 'projectId', format: 'uuid' })
@ApiParam({ name: TASK_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(
  `organizations/:${ORGANIZATION_ID_PARAM}/projects/:projectId/tasks/:${TASK_ID_PARAM}/comments`,
)
export class CommentsController {
  constructor(
    private readonly createCommentUseCase: CreateCommentUseCase,
    private readonly listCommentsUseCase: ListCommentsUseCase,
    private readonly updateCommentUseCase: UpdateCommentUseCase,
    private readonly deleteCommentUseCase: DeleteCommentUseCase,
  ) {}

  @Post()
  @AuthorizeProject('comment.create')
  @RateLimit({ user: { limit: 300, ttl: hours(1) } })
  @ApiOperation({ summary: 'Comment a task' })
  @ApiCreatedResponse({
    description: 'Comment created',
    type: CommentResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: TASK_NOT_FOUND })
  @ApiConflictResponse({ description: PROJECT_ARCHIVED })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  create(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param(TASK_ID_PARAM) taskId: string,
    @Body() { content }: CommentDto,
  ): Promise<CommentDetails> {
    return this.createCommentUseCase.execute(
      { organizationId, projectId: id, taskId },
      userId,
      content,
    );
  }

  @Get()
  @AuthorizeProject('project.view')
  @ApiOperation({ summary: 'List the comments of a task' })
  @ApiOkResponse({
    description: 'From the oldest to the newest',
    type: CommentsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiNotFoundResponse({ description: TASK_NOT_FOUND })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @Param(TASK_ID_PARAM) taskId: string,
    @Query() query: PageQueryDto,
  ): Promise<Page<CommentDetails>> {
    return this.listCommentsUseCase.execute(
      { organizationId, projectId: id, taskId },
      query.toPageRequest(),
    );
  }

  @Patch(`:${COMMENT_ID_PARAM}`)
  @AuthorizeProject('comment.edit_own')
  @ApiParam({ name: COMMENT_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'Change a comment',
    description: 'Only its author.',
  })
  @ApiOkResponse({
    description: 'The changed comment',
    type: CommentResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: NOT_OWN_COMMENT })
  @ApiNotFoundResponse({ description: COMMENT_NOT_FOUND })
  @ApiConflictResponse({ description: PROJECT_ARCHIVED })
  update(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param(TASK_ID_PARAM) taskId: string,
    @Param(COMMENT_ID_PARAM) commentId: string,
    @Body() { content }: CommentDto,
  ): Promise<CommentDetails> {
    return this.updateCommentUseCase.execute(
      { organizationId, projectId: id, taskId },
      commentId,
      userId,
      content,
    );
  }

  @Delete(`:${COMMENT_ID_PARAM}`)
  @HttpCode(HttpStatus.NO_CONTENT)
  @AuthorizeProject('comment.delete_own')
  @ApiParam({ name: COMMENT_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'Delete a comment',
    description:
      'Its author, and for any comment, owners and admins of the organization, and leads. It cannot be restored.',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiForbiddenResponse({ description: NOT_OWN_COMMENT })
  @ApiNotFoundResponse({ description: COMMENT_NOT_FOUND })
  @ApiConflictResponse({ description: PROJECT_ARCHIVED })
  delete(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param(TASK_ID_PARAM) taskId: string,
    @Param(COMMENT_ID_PARAM) commentId: string,
  ): Promise<void> {
    return this.deleteCommentUseCase.execute(
      { organizationId, projectId: id, taskId },
      commentId,
      userId,
    );
  }
}
