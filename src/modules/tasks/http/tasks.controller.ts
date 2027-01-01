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
import type { Page } from '../../../common/pagination/index.js';
import {
  AuthorizeProject,
  CurrentProject,
  type AccessibleProject,
} from '../../projects/index.js';
import { CreateTaskUseCase } from '../application/create-task.use-case.js';
import { DeleteTaskUseCase } from '../application/delete-task.use-case.js';
import { GetBoardUseCase } from '../application/get-board.use-case.js';
import { GetTaskUseCase } from '../application/get-task.use-case.js';
import { ListTasksUseCase } from '../application/list-tasks.use-case.js';
import type {
  Board,
  TaskDetails,
  TaskSummary,
} from '../application/tasks.types.js';
import { UpdateTaskUseCase } from '../application/update-task.use-case.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { ListTasksQueryDto } from './dto/list-tasks.query-dto.js';
import {
  BoardResponseDto,
  TaskResponseDto,
  TasksPageResponseDto,
} from './dto/task.response-dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';

const TASK_ID_PARAM = 'taskId';

const PROJECT_NOT_FOUND =
  'The organization or the project does not exist, or the user cannot see it';
const TASK_NOT_FOUND =
  'The organization, the project or the task does not exist, or the user cannot see it';
const INSUFFICIENT_PROJECT_ROLE =
  'Untrusted request origin, or insufficient role in the project';
const ARCHIVED = 'The organization or the project is archived';

@ApiTags('tasks')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiParam({ name: 'projectId', format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/projects/:projectId/tasks`)
export class TasksController {
  constructor(
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly listTasksUseCase: ListTasksUseCase,
    private readonly getBoardUseCase: GetBoardUseCase,
    private readonly getTaskUseCase: GetTaskUseCase,
    private readonly updateTaskUseCase: UpdateTaskUseCase,
    private readonly deleteTaskUseCase: DeleteTaskUseCase,
  ) {}

  @Post()
  @AuthorizeProject('task.write')
  @RateLimit({ user: { limit: 300, ttl: hours(1) } })
  @ApiOperation({ summary: 'Create a task' })
  @ApiCreatedResponse({ description: 'Task created', type: TaskResponseDto })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  @ApiConflictResponse({ description: ARCHIVED })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  create(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Body() dto: CreateTaskDto,
  ): Promise<TaskDetails> {
    return this.createTaskUseCase.execute(organizationId, id, userId, dto);
  }

  @Get()
  @AuthorizeProject('project.view')
  @ApiOperation({ summary: 'List the tasks of a project' })
  @ApiOkResponse({
    description:
      'From the most to the least urgent, and then from the oldest to the newest',
    type: TasksPageResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid limit, cursor, status or priority',
  })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @Query() query: ListTasksQueryDto,
  ): Promise<Page<TaskSummary>> {
    return this.listTasksUseCase.execute({
      organizationId,
      projectId: id,
      status: query.status,
      priority: query.priority,
      page: query.toPageRequest(),
    });
  }

  // Before `:taskId`, which would take it.
  @Get('board')
  @AuthorizeProject('project.view')
  @ApiOperation({
    summary: 'Get the Kanban board: the first tasks of each status',
    description: 'In the same order as the listing.',
  })
  @ApiOkResponse({ description: 'The board', type: BoardResponseDto })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  getBoard(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
  ): Promise<Board> {
    return this.getBoardUseCase.execute(organizationId, id);
  }

  @Get(`:${TASK_ID_PARAM}`)
  @AuthorizeProject('project.view')
  @ApiParam({ name: TASK_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Get a task' })
  @ApiOkResponse({ description: 'The task', type: TaskResponseDto })
  @ApiNotFoundResponse({ description: TASK_NOT_FOUND })
  get(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @Param(TASK_ID_PARAM) taskId: string,
  ): Promise<TaskDetails> {
    return this.getTaskUseCase.execute({
      organizationId,
      projectId: id,
      taskId,
    });
  }

  @Patch(`:${TASK_ID_PARAM}`)
  @AuthorizeProject('task.write')
  @ApiParam({ name: TASK_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Change the fields that are sent' })
  @ApiOkResponse({ description: 'The changed task', type: TaskResponseDto })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: TASK_NOT_FOUND })
  @ApiConflictResponse({ description: ARCHIVED })
  update(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param(TASK_ID_PARAM) taskId: string,
    @Body() dto: UpdateTaskDto,
  ): Promise<TaskDetails> {
    return this.updateTaskUseCase.execute(
      { organizationId, projectId: id, taskId },
      userId,
      dto,
    );
  }

  @Delete(`:${TASK_ID_PARAM}`)
  @HttpCode(HttpStatus.NO_CONTENT)
  @AuthorizeProject('task.delete')
  @ApiParam({ name: TASK_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'Delete a task',
    description:
      'For owners and admins of the organization, and for leads. It cannot be restored.',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: TASK_NOT_FOUND })
  @ApiConflictResponse({ description: ARCHIVED })
  delete(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param(TASK_ID_PARAM) taskId: string,
  ): Promise<void> {
    return this.deleteTaskUseCase.execute(
      { organizationId, projectId: id, taskId },
      userId,
    );
  }
}
