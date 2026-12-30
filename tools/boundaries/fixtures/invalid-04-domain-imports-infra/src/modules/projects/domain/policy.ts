import { Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import type { EntityManager } from 'typeorm';
import { DATA_SOURCE_NAME } from '../../../common/database/data-source.js';
import type { DatabaseModuleContract } from '../../../common/database/index.js';
import type { ProjectDto } from '../http/project.dto.js';
import { ProjectEntity } from '../persistence/project.entity.js';

@Injectable()
export class InvalidPolicy {
  describe(
    pool: Pool,
    manager: EntityManager,
    contract: DatabaseModuleContract,
    dto: ProjectDto,
  ): string {
    return `${DATA_SOURCE_NAME}:${new ProjectEntity().id}:${dto.name}:${contract.name}:${String(pool)}:${String(manager)}`;
  }
}
