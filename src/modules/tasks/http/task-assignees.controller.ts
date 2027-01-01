import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Put,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentOrganization,
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import {
  AuthorizeProject,
  CurrentProject,
  INSUFFICIENT_PROJECT_ROLE,
  PROJECT_ARCHIVED,
  type AccessibleProject,
} from '../../projects/index.js';
import { AssignTaskUseCase } from '../application/assignees/assign-task.use-case.js';
import { UnassignTaskUseCase } from '../application/assignees/unassign-task.use-case.js';
import type { TaskAssignee } from '../application/tasks.types.js';
import { MAX_ASSIGNEES } from '../domain/task-attributes.js';
import { TASK_NOT_FOUND } from './api-descriptions.js';
import { TaskAssigneeResponseDto } from './dto/task.response-dto.js';

@ApiTags('tasks')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiParam({ name: 'projectId', format: 'uuid' })
@ApiParam({ name: 'taskId', format: 'uuid' })
@ApiParam({ name: 'userId', format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(
  `organizations/:${ORGANIZATION_ID_PARAM}/projects/:projectId/tasks/:taskId/assignees`,
)
export class TaskAssigneesController {
  constructor(
    private readonly assignTaskUseCase: AssignTaskUseCase,
    private readonly unassignTaskUseCase: UnassignTaskUseCase,
  ) {}

  @Put(':userId')
  @AuthorizeProject('task.assign')
  @ApiOperation({
    summary: 'Assign a task to a participant',
    description: `Only leads and contributors of the project can have tasks. Up to ${MAX_ASSIGNEES} in each one.`,
  })
  @ApiOkResponse({
    description: 'The assignee, also if they already were',
    type: TaskAssigneeResponseDto,
  })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: TASK_NOT_FOUND })
  @ApiConflictResponse({
    description: `${PROJECT_ARCHIVED}, the person cannot have tasks in the project, or the task has too many assignees`,
  })
  assign(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() user: AuthenticatedUser,
    @Param('taskId') taskId: string,
    @Param('userId') userId: string,
  ): Promise<TaskAssignee> {
    return this.assignTaskUseCase.execute(
      { organizationId, projectId: id, taskId },
      user.userId,
      userId,
    );
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AuthorizeProject('task.assign')
  @ApiOperation({ summary: 'Unassign a task from a person' })
  @ApiNoContentResponse({ description: 'Unassigned' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({
    description: `${TASK_NOT_FOUND}. Also if the person is not assigned to it`,
  })
  @ApiConflictResponse({ description: PROJECT_ARCHIVED })
  unassign(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() user: AuthenticatedUser,
    @Param('taskId') taskId: string,
    @Param('userId') userId: string,
  ): Promise<void> {
    return this.unassignTaskUseCase.execute(
      { organizationId, projectId: id, taskId },
      user.userId,
      userId,
    );
  }
}
