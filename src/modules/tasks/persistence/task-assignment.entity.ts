import { Column, Entity, ForeignKey, Index, PrimaryColumn } from 'typeorm';
import { Task } from './task.entity.js';

@Entity('task_assignments')
@Index('idx_task_assignments_org_user_project', [
  'organizationId',
  'userId',
  'projectId',
])
@ForeignKey(
  () => Task,
  ['organizationId', 'projectId', 'taskId'],
  ['organizationId', 'projectId', 'id'],
  {
    name: 'fk_task_assignments_task',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'ProjectMembership',
  ['organizationId', 'projectId', 'userId'],
  ['organizationId', 'projectId', 'userId'],
  {
    name: 'fk_task_assignments_project_membership',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'assignedByUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_task_assignments_assigned_by_membership',
    onDelete: 'RESTRICT',
  },
)
export class TaskAssignment {
  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  projectId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_task_assignments',
  })
  taskId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_task_assignments',
  })
  userId!: string;

  @Column({ type: 'uuid' })
  assignedByUserId!: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  assignedAt!: Date;
}
