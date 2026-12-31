import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type { OrganizationRole } from '../../../common/access/index.js';
import { Organization } from './organization.entity.js';

export type OrganizationMembershipStatus = 'ACTIVE' | 'REVOKED';

@Entity('organization_memberships')
@Unique('uq_organization_memberships_org_user', ['organizationId', 'userId'])
@Index('idx_organization_memberships_user_id', ['userId'])
@Check(
  'chk_organization_memberships_role',
  `"role" IN ('OWNER', 'ADMIN', 'PROJECT_MANAGER', 'MEMBER')`,
)
@Check(
  'chk_organization_memberships_status',
  `"status" IN ('ACTIVE', 'REVOKED')`,
)
@Check(
  'chk_organization_memberships_revoked_at',
  `("status" = 'REVOKED') = ("revoked_at" IS NOT NULL)`,
)
export class OrganizationMembership {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'pk_organization_memberships',
  })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'organization_id',
    referencedColumnName: 'id',
    foreignKeyConstraintName: 'fk_organization_memberships_organization_id',
  })
  organization!: Organization;

  @ForeignKey('User', 'id', {
    name: 'fk_organization_memberships_user_id',
    onDelete: 'RESTRICT',
  })
  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'text' })
  role!: OrganizationRole;

  @Column({ type: 'text' })
  status!: OrganizationMembershipStatus;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  joinedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
