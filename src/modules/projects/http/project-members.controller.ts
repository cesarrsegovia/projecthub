import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import { ListProjectMembersUseCase } from '../application/members/list-project-members.use-case.js';
import { PutProjectMemberUseCase } from '../application/members/put-project-member.use-case.js';
import { RemoveProjectMemberUseCase } from '../application/members/remove-project-member.use-case.js';
import type {
  AccessibleProject,
  ProjectMember,
} from '../application/projects.types.js';
import {
  INSUFFICIENT_PROJECT_ROLE,
  PROJECT_NOT_FOUND,
} from './api-descriptions.js';
import { AuthorizeProject } from './authorize-project.decorator.js';
import { ProjectMemberDto } from './dto/project-member.dto.js';
import {
  ProjectMemberResponseDto,
  ProjectMembersPageResponseDto,
} from './dto/project-member.response-dto.js';
import { CurrentProject } from './project-context.js';
import { PROJECT_ID_PARAM } from './project.guard.js';

@ApiTags('projects')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(
  `organizations/:${ORGANIZATION_ID_PARAM}/projects/:${PROJECT_ID_PARAM}/members`,
)
export class ProjectMembersController {
  constructor(
    private readonly listProjectMembersUseCase: ListProjectMembersUseCase,
    private readonly putProjectMemberUseCase: PutProjectMemberUseCase,
    private readonly removeProjectMemberUseCase: RemoveProjectMemberUseCase,
  ) {}

  @Get()
  @AuthorizeProject('project.view')
  @ApiOperation({ summary: 'List the participants of a project' })
  @ApiOkResponse({
    description:
      'Only active members of the organization, from the oldest to the newest',
    type: ProjectMembersPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @Query() query: PageQueryDto,
  ): Promise<Page<ProjectMember>> {
    return this.listProjectMembersUseCase.execute(
      organizationId,
      id,
      query.toPageRequest(),
    );
  }

  @Put(':userId')
  @AuthorizeProject('participant.manage')
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Add a member to a project or change their role',
    description:
      'For owners and admins of the organization, and for leads. A lead cannot name another lead, nor change one, themselves included.',
  })
  @ApiOkResponse({
    description: 'The participant',
    type: ProjectMemberResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({
    description: `${PROJECT_NOT_FOUND}. Also if the person is not an active member of the organization`,
  })
  @ApiConflictResponse({
    description: 'The organization or the project is archived',
  })
  put(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Body() { role }: ProjectMemberDto,
  ): Promise<ProjectMember> {
    return this.putProjectMemberUseCase.execute({
      organizationId,
      projectId: id,
      actorUserId: user.userId,
      userId,
      role,
    });
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AuthorizeProject('participant.manage')
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Remove a participant from a project',
    description:
      'For owners and admins of the organization, and for leads. A lead cannot remove a lead, themselves included.',
  })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({
    description: `${PROJECT_NOT_FOUND}. Also if the person does not participate in it`,
  })
  @ApiConflictResponse({
    description: 'The organization or the project is archived',
  })
  remove(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
  ): Promise<void> {
    return this.removeProjectMemberUseCase.execute({
      organizationId,
      projectId: id,
      actorUserId: user.userId,
      userId,
    });
  }
}
