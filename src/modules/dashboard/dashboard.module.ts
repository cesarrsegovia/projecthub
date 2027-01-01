import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/index.js';
import { GetDashboardUseCase } from './application/get-dashboard.use-case.js';
import { ListDashboardProjectsUseCase } from './application/list-dashboard-projects.use-case.js';
import { ListMyTasksUseCase } from './application/list-my-tasks.use-case.js';
import { TodayService } from './application/today.service.js';
import { DashboardController } from './http/dashboard.controller.js';
import { MyTasksController } from './http/my-tasks.controller.js';
import { DashboardRepository } from './persistence/dashboard.repository.js';

@Module({
  imports: [ProjectsModule],
  controllers: [DashboardController, MyTasksController],
  providers: [
    DashboardRepository,
    GetDashboardUseCase,
    ListDashboardProjectsUseCase,
    ListMyTasksUseCase,
    TodayService,
  ],
})
export class DashboardModule {}
