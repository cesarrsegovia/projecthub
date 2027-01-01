import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { ProjectRole } from '../domain/project-attributes.js';

@Injectable()
export class ProjectMembershipsRepository {
  async insert(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO "project_memberships"
         ("organization_id", "project_id", "user_id", "role")
       VALUES ($1, $2, $3, $4)`,
      [organizationId, projectId, userId, role],
    );
  }
}
