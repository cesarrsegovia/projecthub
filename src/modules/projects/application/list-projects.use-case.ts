import { Injectable } from '@nestjs/common';
import type { Page } from '../../../common/pagination/index.js';
import {
  ProjectAccessService,
  type ProjectListRequest,
} from './project-access.service.js';
import type { AccessibleProject } from './projects.types.js';

@Injectable()
export class ListProjectsUseCase {
  constructor(private readonly access: ProjectAccessService) {}

  execute(request: ProjectListRequest): Promise<Page<AccessibleProject>> {
    return this.access.list(request);
  }
}
