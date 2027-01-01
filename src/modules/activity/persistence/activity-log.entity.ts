import {
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { ActivityMetadataValue } from '../domain/activity-record.js';

@Entity('activity_logs')
@ForeignKey(
  'Project',
  ['organizationId', 'projectId'],
  ['organizationId', 'id'],
  {
    name: 'fk_activity_logs_project',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'actorUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_activity_logs_actor_membership',
    onDelete: 'RESTRICT',
  },
)
@Index('idx_activity_logs_org_created_at', { synchronize: false })
@Index('idx_activity_logs_org_project_created_at', { synchronize: false })
@Index('idx_activity_logs_org_resource', [
  'organizationId',
  'resourceType',
  'resourceId',
])
export class ActivityLog {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'pk_activity_logs',
  })
  id!: string;

  @ForeignKey('Organization', 'id', {
    name: 'fk_activity_logs_organization_id',
    onDelete: 'RESTRICT',
  })
  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid', nullable: true })
  projectId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @Column({ type: 'text' })
  action!: string;

  @Column({ type: 'text' })
  resourceType!: string;

  @Column({ type: 'uuid' })
  resourceId!: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, ActivityMetadataValue> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
