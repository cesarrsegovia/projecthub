import { Column, Entity, ForeignKey, Index, PrimaryColumn } from 'typeorm';
import { Team } from './team.entity.js';

@Entity('team_memberships')
@Index('idx_team_memberships_org_user', ['organizationId', 'userId'])
@ForeignKey(
  () => Team,
  ['organizationId', 'teamId'],
  ['organizationId', 'id'],
  {
    name: 'fk_team_memberships_team',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'userId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_team_memberships_membership',
    onDelete: 'RESTRICT',
  },
)
export class TeamMembership {
  @Column({ type: 'uuid' })
  organizationId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_team_memberships',
  })
  teamId!: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_team_memberships',
  })
  userId!: string;

  @Column({ type: 'boolean' })
  isLead!: boolean;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  joinedAt!: Date;
}
