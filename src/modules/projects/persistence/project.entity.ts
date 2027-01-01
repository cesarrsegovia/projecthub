import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type {
  ProjectStatus,
  ProjectVisibility,
} from '../domain/project-attributes.js';

@Entity('projects')
@Unique('uq_projects_org_id', ['organizationId', 'id'])
@Index('idx_projects_org_created_at_active', ['organizationId', 'createdAt'], {
  where: '"archived_at" IS NULL',
})
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'createdByUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_projects_created_by_membership',
    onDelete: 'RESTRICT',
  },
)
@Check('chk_projects_visibility', `"visibility" IN ('PUBLIC', 'PRIVATE')`)
@Check('chk_projects_status', `"status" IN ('PLANNED', 'ACTIVE', 'COMPLETED')`)
@Check('chk_projects_dates', `"due_date" >= "start_date"`)
export class Project {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_projects' })
  id!: string;

  @ForeignKey('Organization', 'id', {
    name: 'fk_projects_organization_id',
    onDelete: 'RESTRICT',
  })
  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'text' })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text' })
  visibility!: ProjectVisibility;

  @Column({ type: 'text' })
  status!: ProjectStatus;

  @Column({ type: 'date', nullable: true })
  startDate!: string | null;

  @Column({ type: 'date', nullable: true })
  dueDate!: string | null;

  @Column({ type: 'uuid' })
  createdByUserId!: string;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;

  @CreateDateColumn({
    type: 'timestamptz',
    default: () => 'statement_timestamp()',
  })
  createdAt!: Date;

  @UpdateDateColumn({
    type: 'timestamptz',
    default: () => 'statement_timestamp()',
  })
  updatedAt!: Date;
}
