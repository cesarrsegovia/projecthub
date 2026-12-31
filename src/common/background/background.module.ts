import { Module } from '@nestjs/common';
import { LoggingModule } from '../logging/index.js';
import { BackgroundTasks } from './background-tasks.service.js';

@Module({
  imports: [LoggingModule],
  providers: [BackgroundTasks],
  exports: [BackgroundTasks],
})
export class BackgroundModule {}
