import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type UserStatus = 'ACTIVE' | 'DISABLED' | 'ANONYMIZED';

@Entity('users')
@Index('uq_users_email_lower', { synchronize: false })
@Check('chk_users_status', `"status" IN ('ACTIVE', 'DISABLED', 'ANONYMIZED')`)
@Check(
  'chk_users_active_password_hash',
  `"status" <> 'ACTIVE' OR "password_hash" IS NOT NULL`,
)
export class User {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_users' })
  id!: string;

  @Column({ type: 'text' })
  email!: string;

  @Column({ type: 'text', nullable: true, select: false })
  passwordHash!: string | null;

  @Column({ type: 'text' })
  firstName!: string;

  @Column({ type: 'text' })
  lastName!: string;

  @Column({ type: 'text' })
  status!: UserStatus;

  @Column({ type: 'timestamptz', nullable: true })
  anonymizedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
