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
import type { InvitationRole } from '../domain/invitation-role.js';
import { OrganizationMembership } from './organization-membership.entity.js';
import { Organization } from './organization.entity.js';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'REVOKED';

@Entity('invitations')
@Unique('uq_invitations_token_hash', ['tokenHash'])
@Index('uq_invitations_org_email_pending', { synchronize: false })
@Index('idx_invitations_invited_email_lower', { synchronize: false })
@ForeignKey(
  () => OrganizationMembership,
  ['organizationId', 'invitedByUserId'],
  ['organizationId', 'userId'],
  {
    name: 'fk_invitations_invited_by_membership',
    onDelete: 'RESTRICT',
  },
)
@Check(
  'chk_invitations_role',
  `"role" IN ('ADMIN', 'PROJECT_MANAGER', 'MEMBER')`,
)
@Check(
  'chk_invitations_status',
  `"status" IN ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED')`,
)
@Check(
  'chk_invitations_accepted_at',
  `("status" = 'ACCEPTED') = ("accepted_at" IS NOT NULL)`,
)
export class Invitation {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'pk_invitations',
  })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'organization_id',
    referencedColumnName: 'id',
    foreignKeyConstraintName: 'fk_invitations_organization_id',
  })
  organization!: Organization;

  @Column({ type: 'text' })
  invitedEmail!: string;

  @Column({ type: 'text' })
  role!: InvitationRole;

  @Column({ type: 'text', select: false })
  tokenHash!: string;

  @Column({ type: 'uuid' })
  invitedByUserId!: string;

  @Column({ type: 'text' })
  status!: InvitationStatus;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  acceptedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
