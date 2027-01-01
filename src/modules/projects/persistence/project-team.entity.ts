import { Column, Entity, ForeignKey, Index, PrimaryColumn } from 'typeorm';
import { Project } from './project.entity.js';

@Entity('project_teams')
@Index('idx_project_teams_org_team', ['organizationId', 'teamId'])
@ForeignKey(
  () => Project,
  ['organizationId', 'projectId'],
  ['organizationId', 'id'],
  {
    name: 'fk_project_teams_project',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey('Team', ['organizationId', 'teamId'], ['organizationId', 'id'], {
  name: 'fk_project_teams_team',
  onDelete: 'RESTRICT',
})
export class ProjectTeam {
  @Column({ type: 'uuid' })
  organizationId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_project_teams',
  })
  projectId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_project_teams',
  })
  teamId!: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  assignedAt!: Date;
}
