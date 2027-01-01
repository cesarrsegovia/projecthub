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

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

@Entity('tasks')
@Unique('uq_tasks_org_id', ['organizationId', 'id'])
@Unique('uq_tasks_org_project_id', ['organizationId', 'projectId', 'id'])
@Index(
  'idx_tasks_org_project_status_active',
  ['organizationId', 'projectId', 'status'],
  { where: '"deleted_at" IS NULL' },
)
@Index('idx_tasks_org_due_date_open', ['organizationId', 'dueDate'], {
  where: `"deleted_at" IS NULL AND "status" <> 'DONE'`,
})
@ForeignKey(
  'Project',
  ['organizationId', 'projectId'],
  ['organizationId', 'id'],
  {
    name: 'fk_tasks_project',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'createdByUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_tasks_created_by_membership',
    onDelete: 'RESTRICT',
  },
)
@Check(
  'chk_tasks_status',
  `"status" IN ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE')`,
)
@Check(
  'chk_tasks_priority',
  `"priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')`,
)
@Check(
  'chk_tasks_completed_at',
  `("status" = 'DONE') = ("completed_at" IS NOT NULL)`,
)
export class Task {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_tasks' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  projectId!: string;

  @Column({ type: 'text' })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text' })
  status!: TaskStatus;

  @Column({ type: 'text' })
  priority!: TaskPriority;

  @Column({ type: 'date', nullable: true })
  dueDate!: string | null;

  @Column({ type: 'uuid' })
  createdByUserId!: string;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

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
