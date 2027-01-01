import {
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity('teams')
@Unique('uq_teams_org_id', ['organizationId', 'id'])
@Index('uq_teams_org_name_active', { synchronize: false })
@ForeignKey(
  'OrganizationMembership',
  ['organizationId', 'createdByUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_teams_created_by_membership',
    onDelete: 'RESTRICT',
  },
)
export class Team {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_teams' })
  id!: string;

  @ForeignKey('Organization', 'id', {
    name: 'fk_teams_organization_id',
    onDelete: 'RESTRICT',
  })
  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'text' })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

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
