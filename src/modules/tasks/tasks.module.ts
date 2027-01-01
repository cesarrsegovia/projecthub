import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { ProjectsModule } from '../projects/index.js';
import { AssignTaskUseCase } from './application/assignees/assign-task.use-case.js';
import { MemberAssignmentsService } from './application/assignees/member-assignments.service.js';
import { UnassignTaskUseCase } from './application/assignees/unassign-task.use-case.js';
import { WithdrawnParticipantService } from './application/assignees/withdrawn-participant.service.js';
import { CommentAccessService } from './application/comments/comment-access.service.js';
import { CreateCommentUseCase } from './application/comments/create-comment.use-case.js';
import { CreateTaskUseCase } from './application/create-task.use-case.js';
import { DeleteCommentUseCase } from './application/comments/delete-comment.use-case.js';
import { DeleteTaskUseCase } from './application/delete-task.use-case.js';
import { GetBoardUseCase } from './application/get-board.use-case.js';
import { GetTaskUseCase } from './application/get-task.use-case.js';
import { ListCommentsUseCase } from './application/comments/list-comments.use-case.js';
import { ListTasksUseCase } from './application/list-tasks.use-case.js';
import { PeopleService } from './application/people.service.js';
import { TaskAccessService } from './application/task-access.service.js';
import { UpdateCommentUseCase } from './application/comments/update-comment.use-case.js';
import { UpdateTaskUseCase } from './application/update-task.use-case.js';
import { CommentsController } from './http/comments.controller.js';
import { TaskAssigneesController } from './http/task-assignees.controller.js';
import { TasksController } from './http/tasks.controller.js';
import { CommentsRepository } from './persistence/comments.repository.js';
import { TaskAssignment } from './persistence/task-assignment.entity.js';
import { TaskAssignmentsRepository } from './persistence/task-assignments.repository.js';
import { TaskComment } from './persistence/task-comment.entity.js';
import { Task } from './persistence/task.entity.js';
import { TasksRepository } from './persistence/tasks.repository.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Task, TaskAssignment, TaskComment]),
    ActivityModule,
    DatabaseModule,
    OrganizationsModule,
    ProjectsModule,
  ],
  controllers: [TasksController, TaskAssigneesController, CommentsController],
  providers: [
    AssignTaskUseCase,
    CommentAccessService,
    CommentsRepository,
    CreateCommentUseCase,
    CreateTaskUseCase,
    DeleteCommentUseCase,
    DeleteTaskUseCase,
    GetBoardUseCase,
    GetTaskUseCase,
    ListCommentsUseCase,
    ListTasksUseCase,
    MemberAssignmentsService,
    PeopleService,
    TaskAccessService,
    TaskAssignmentsRepository,
    TasksRepository,
    UnassignTaskUseCase,
    UpdateCommentUseCase,
    UpdateTaskUseCase,
    WithdrawnParticipantService,
  ],
  exports: [MemberAssignmentsService],
})
export class TasksModule {}
