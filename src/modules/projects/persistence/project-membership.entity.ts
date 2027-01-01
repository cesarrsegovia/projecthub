import {
  Check,
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import type { ProjectRole } from '../domain/project-attributes.js';
import { Project } from './project.entity.js';

@Entity('project_memberships')
@Unique('uq_project_memberships_org_project_user', [
  'organizationId',
  'projectId',
  'userId',
])
@Index('idx_project_memberships_org_user', ['organizationId', 'userId'])
@ForeignKey(
  () => Project,
  ['organizationId', 'projectId'],
  ['organizationId', 'id'],
  {
    name: 'fk_project_memberships_project',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'userId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_project_memberships_membership',
    onDelete: 'RESTRICT',
  },
)
@Check(
  'chk_project_memberships_role',
  `"role" IN ('LEAD', 'CONTRIBUTOR', 'VIEWER')`,
)
export class ProjectMembership {
  @Column({ type: 'uuid' })
  organizationId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_project_memberships',
  })
  projectId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_project_memberships',
  })
  userId!: string;

  @Column({ type: 'text' })
  role!: ProjectRole;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  joinedAt!: Date;
}
