import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * To find every invitation to an email, in any organization. The unique index
 * of the pending ones cannot: it begins with the organization.
 */
export class AddInvitedEmailIndex1798848000000 implements MigrationInterface {
  name = 'AddInvitedEmailIndex1798848000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX "idx_invitations_invited_email_lower" ON "invitations" (lower("invited_email"))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "idx_invitations_invited_email_lower"');
  }
}
