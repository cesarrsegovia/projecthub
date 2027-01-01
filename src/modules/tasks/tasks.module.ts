import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaskAssignment } from './persistence/task-assignment.entity.js';
import { TaskComment } from './persistence/task-comment.entity.js';
import { Task } from './persistence/task.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Task, TaskAssignment, TaskComment])],
})
export class TasksModule {}
