import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { ProjectsModule } from '../projects/index.js';
import { CreateTaskUseCase } from './application/create-task.use-case.js';
import { DeleteTaskUseCase } from './application/delete-task.use-case.js';
import { GetBoardUseCase } from './application/get-board.use-case.js';
import { GetTaskUseCase } from './application/get-task.use-case.js';
import { ListTasksUseCase } from './application/list-tasks.use-case.js';
import { PeopleService } from './application/people.service.js';
import { TaskAccessService } from './application/task-access.service.js';
import { UpdateTaskUseCase } from './application/update-task.use-case.js';
import { TasksController } from './http/tasks.controller.js';
import { TaskAssignment } from './persistence/task-assignment.entity.js';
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
  controllers: [TasksController],
  providers: [
    CreateTaskUseCase,
    DeleteTaskUseCase,
    GetBoardUseCase,
    GetTaskUseCase,
    ListTasksUseCase,
    PeopleService,
    TaskAccessService,
    TasksRepository,
    UpdateTaskUseCase,
  ],
})
export class TasksModule {}
