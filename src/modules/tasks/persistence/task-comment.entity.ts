import {
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Task } from './task.entity.js';

@Entity('task_comments')
@Index(
  'idx_task_comments_org_task_created_at_active',
  ['organizationId', 'taskId', 'createdAt'],
  { where: '"deleted_at" IS NULL' },
)
@ForeignKey(
  () => Task,
  ['organizationId', 'taskId'],
  ['organizationId', 'id'],
  {
    name: 'fk_task_comments_task',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'authorUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_task_comments_author_membership',
    onDelete: 'RESTRICT',
  },
)
export class TaskComment {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'pk_task_comments',
  })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  taskId!: string;

  @Column({ type: 'uuid' })
  authorUserId!: string;

  @Column({ type: 'text' })
  content!: string;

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
