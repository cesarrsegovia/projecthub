import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import {
  buildDatabaseOptions,
  migrationFiles,
} from '../src/common/database/database.options.js';
import * as identityPublicApi from '../src/modules/identity/index.js';
import { PasswordResetToken } from '../src/modules/identity/persistence/password-reset-token.entity.js';
import { PasswordResetTokensRepository } from '../src/modules/identity/persistence/password-reset-tokens.repository.js';
import { Session } from '../src/modules/identity/persistence/session.entity.js';
import { SessionsRepository } from '../src/modules/identity/persistence/sessions.repository.js';
import { User } from '../src/modules/identity/persistence/user.entity.js';
import { UsersRepository } from '../src/modules/identity/persistence/users.repository.js';
import { captureError } from './support/capture-error.js';
import { runMigrations } from './support/run-migrations.js';
import { useTestEnv } from './support/test-env.js';

describe('Identity schema, constraints, entities, and migrations', () => {
  useTestEnv();

  let app: INestApplication | undefined;
  let dataSource: DataSource;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    if (app !== undefined) {
      await app.close();
      app = undefined;
    }
  });

  async function insertActiveUser(
    email = 'ana@example.com',
  ): Promise<{ id: string }> {
    const rows = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       RETURNING "id"`,
      [email, '$argon2id$v=19$m=19456,t=2,p=1$salt$hash', 'Ana', 'García'],
    );
    const row = rows[0];
    if (row === undefined) {
      throw new Error('Expected inserted user row');
    }
    return row;
  }

  it('does not export persistence entities or repositories from the public module index', () => {
    const exported = Object.values(identityPublicApi);

    for (const internal of [
      User,
      Session,
      PasswordResetToken,
      UsersRepository,
      SessionsRepository,
      PasswordResetTokensRepository,
    ]) {
      expect(exported).not.toContain(internal);
    }
  });

  it('registers User, Session, and PasswordResetToken without inverse relations, cascade, eager, or schema drift', async () => {
    const userMeta = dataSource.getMetadata(User);
    const sessionMeta = dataSource.getMetadata(Session);
    const resetMeta = dataSource.getMetadata(PasswordResetToken);

    expect(userMeta.relations).toHaveLength(0);

    for (const meta of [sessionMeta, resetMeta]) {
      expect(meta.relations).toHaveLength(1);
      const relation = meta.relations[0];
      expect(relation?.propertyName).toBe('user');
      expect(relation?.isEager).toBe(false);
      expect(relation?.isCascadeInsert).toBe(false);
      expect(relation?.isCascadeUpdate).toBe(false);
      expect(relation?.isCascadeRemove).toBe(false);
      expect(relation?.isCascadeSoftRemove).toBe(false);
      expect(relation?.isCascadeRecover).toBe(false);
      expect(relation?.onDelete).toBe('RESTRICT');
    }

    const schemaDiff = await dataSource.driver.createSchemaBuilder().log();
    expect(schemaDiff.upQueries).toEqual([]);
  });

  it('does not load passwordHash or tokenHash by default (select: false)', async () => {
    const userRepo = dataSource.getRepository(User);
    const sessionRepo = dataSource.getRepository(Session);
    const resetRepo = dataSource.getRepository(PasswordResetToken);

    const insertedUser = await userRepo.insert({
      email: 'sofia@example.com',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$salt$secretHash',
      firstName: 'Sofía',
      lastName: 'López',
      status: 'ACTIVE',
      anonymizedAt: null,
    });
    const userId = insertedUser.identifiers[0]?.['id'] as string;

    const expiresAt = new Date('2027-01-15T00:00:00Z');
    const insertedSession = await sessionRepo.insert({
      userId,
      tokenHash: 'sha256-session-secret-hash',
      expiresAt,
      revokedAt: null,
    });
    const sessionId = insertedSession.identifiers[0]?.['id'] as string;

    const insertedReset = await resetRepo.insert({
      userId,
      tokenHash: 'sha256-reset-secret-hash',
      expiresAt,
      usedAt: null,
    });
    const resetId = insertedReset.identifiers[0]?.['id'] as string;

    const loadedUser = await userRepo.findOneByOrFail({ id: userId });
    const loadedSession = await sessionRepo.findOneByOrFail({ id: sessionId });
    const loadedReset = await resetRepo.findOneByOrFail({ id: resetId });

    expect(loadedUser.passwordHash).toBeUndefined();
    expect(loadedSession.tokenHash).toBeUndefined();
    expect(loadedSession.user).toBeUndefined();
    expect(loadedReset.tokenHash).toBeUndefined();
    expect(loadedReset.user).toBeUndefined();
  });

  it('rejects duplicate user emails differing only in letter case', async () => {
    await insertActiveUser('Ana.Garcia@Example.COM');

    const error = await captureError(
      insertActiveUser('ana.garcia@example.com'),
    );

    expect(error).toMatchObject({
      code: '23505',
      constraint: 'uq_users_email_lower',
    });
  });

  it('rejects unknown user status values and allows ACTIVE, DISABLED, and ANONYMIZED', async () => {
    const invalidStatusError = await captureError(
      dataSource.query(
        `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
         VALUES ($1, $2, $3, $4, $5)`,
        ['bad@example.com', 'hash', 'Bad', 'Status', 'SUSPENDED'],
      ),
    );

    expect(invalidStatusError).toMatchObject({
      code: '23514',
      constraint: 'chk_users_status',
    });

    await expect(
      dataSource.query(
        `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status", "anonymized_at")
         VALUES
           ('disabled@example.com', NULL, 'Disabled', 'User', 'DISABLED', NULL),
           ('anon@example.invalid', NULL, 'Deleted', 'User', 'ANONYMIZED', now())`,
      ),
    ).resolves.toBeDefined();
  });

  it('rejects an ACTIVE user without password_hash on insert and update', async () => {
    const insertError = await captureError(
      dataSource.query(
        `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
         VALUES ('nopass@example.com', NULL, 'No', 'Pass', 'ACTIVE')`,
      ),
    );

    expect(insertError).toMatchObject({
      code: '23514',
      constraint: 'chk_users_active_password_hash',
    });

    const user = await insertActiveUser('active@example.com');
    const updateError = await captureError(
      dataSource.query(
        `UPDATE "users" SET "password_hash" = NULL WHERE "id" = $1`,
        [user.id],
      ),
    );

    expect(updateError).toMatchObject({
      code: '23514',
      constraint: 'chk_users_active_password_hash',
    });
  });

  it('rejects duplicate token_hash in sessions and in password_reset_tokens', async () => {
    const user = await insertActiveUser('tokens@example.com');

    await dataSource.query(
      `INSERT INTO "sessions" ("user_id", "token_hash", "expires_at")
       VALUES ($1, 'repeated-session-hash', now() + interval '7 days')`,
      [user.id],
    );
    const duplicateSessionError = await captureError(
      dataSource.query(
        `INSERT INTO "sessions" ("user_id", "token_hash", "expires_at")
         VALUES ($1, 'repeated-session-hash', now() + interval '7 days')`,
        [user.id],
      ),
    );

    expect(duplicateSessionError).toMatchObject({
      code: '23505',
      constraint: 'uq_sessions_token_hash',
    });

    await dataSource.query(
      `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
       VALUES ($1, 'repeated-reset-hash', now() + interval '30 minutes')`,
      [user.id],
    );
    const duplicateResetError = await captureError(
      dataSource.query(
        `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
         VALUES ($1, 'repeated-reset-hash', now() + interval '30 minutes')`,
        [user.id],
      ),
    );

    expect(duplicateResetError).toMatchObject({
      code: '23505',
      constraint: 'uq_password_reset_tokens_token_hash',
    });
  });

  it('prevents deleting a user who has sessions or password reset tokens (ON DELETE RESTRICT) and rejects orphan user_id', async () => {
    const missingUserId = '00000000-0000-4000-8000-000000000000';
    const orphanSessionError = await captureError(
      dataSource.query(
        `INSERT INTO "sessions" ("user_id", "token_hash", "expires_at")
         VALUES ($1, 'orphan-session-hash', now() + interval '7 days')`,
        [missingUserId],
      ),
    );
    expect(orphanSessionError).toMatchObject({
      code: '23503',
      constraint: 'fk_sessions_user_id',
    });

    const orphanResetError = await captureError(
      dataSource.query(
        `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
         VALUES ($1, 'orphan-reset-hash', now() + interval '30 minutes')`,
        [missingUserId],
      ),
    );
    expect(orphanResetError).toMatchObject({
      code: '23503',
      constraint: 'fk_password_reset_tokens_user_id',
    });

    const userWithSession = await insertActiveUser('with-session@example.com');
    await dataSource.query(
      `INSERT INTO "sessions" ("user_id", "token_hash", "expires_at")
       VALUES ($1, 'session-restrict-hash', now() + interval '7 days')`,
      [userWithSession.id],
    );

    // SQLSTATE 23001 (restrict_violation) specifically proves ON DELETE RESTRICT.
    const sessionRestrictError = await captureError(
      dataSource.query(`DELETE FROM "users" WHERE "id" = $1`, [
        userWithSession.id,
      ]),
    );
    expect(sessionRestrictError).toMatchObject({
      code: '23001',
      constraint: 'fk_sessions_user_id',
    });

    const userWithReset = await insertActiveUser('with-reset@example.com');
    await dataSource.query(
      `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
       VALUES ($1, 'reset-restrict-hash', now() + interval '30 minutes')`,
      [userWithReset.id],
    );

    const resetRestrictError = await captureError(
      dataSource.query(`DELETE FROM "users" WHERE "id" = $1`, [
        userWithReset.id,
      ]),
    );
    expect(resetRestrictError).toMatchObject({
      code: '23001',
      constraint: 'fk_password_reset_tokens_user_id',
    });
  });

  it('creates the expected indexes on users, sessions, and password_reset_tokens', async () => {
    const rows = await dataSource.query<
      Array<{ tablename: string; indexname: string }>
    >(
      `SELECT tablename, indexname
       FROM pg_indexes
       WHERE schemaname = 'public'
         AND tablename IN ('users', 'sessions', 'password_reset_tokens')`,
    );

    expect(rows).toEqual(
      expect.arrayContaining([
        { tablename: 'users', indexname: 'uq_users_email_lower' },
        { tablename: 'sessions', indexname: 'idx_sessions_user_id' },
        {
          tablename: 'password_reset_tokens',
          indexname: 'idx_password_reset_tokens_user_id',
        },
      ]),
    );
  });

  it('applies, reverts all, and re-applies migrations in an isolated database with only DATABASE_URL in production mode', async () => {
    const baseDatabaseUrl = inject('databaseUrl');
    const tempDbName = `identity_migrations_${randomUUID().replaceAll('-', '')}`;
    const tempUrl = new URL(baseDatabaseUrl);
    tempUrl.pathname = `/${tempDbName}`;
    const tempDatabaseUrl = tempUrl.toString();

    async function queryIdentityTables(ds: DataSource) {
      return ds.query<
        Array<{
          users_table: string | null;
          sessions_table: string | null;
          reset_table: string | null;
        }>
      >(
        `SELECT
           to_regclass('public.users')::text AS users_table,
           to_regclass('public.sessions')::text AS sessions_table,
           to_regclass('public.password_reset_tokens')::text AS reset_table`,
      );
    }

    const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
    await adminClient.connect();

    let migrationDataSource: DataSource | undefined;
    try {
      await adminClient.query(`CREATE DATABASE "${tempDbName}"`);

      migrationDataSource = await new DataSource({
        ...buildDatabaseOptions(tempDatabaseUrl),
        migrations: [
          migrationFiles(
            join(import.meta.dirname, '../src/common/database/migrations'),
          ),
        ],
      }).initialize();

      const applied = await migrationDataSource.runMigrations();
      expect(applied.length).toBeGreaterThan(0);
      expect(await queryIdentityTables(migrationDataSource)).toEqual([
        {
          users_table: 'users',
          sessions_table: 'sessions',
          reset_table: 'password_reset_tokens',
        },
      ]);

      for (let i = 0; i < applied.length; i += 1) {
        await migrationDataSource.undoLastMigration();
      }

      const remainingMigrations = await migrationDataSource.query<
        Array<{ count: number }>
      >(`SELECT COUNT(*)::int AS count FROM "migrations"`);
      expect(remainingMigrations).toEqual([{ count: 0 }]);

      expect(await queryIdentityTables(migrationDataSource)).toEqual([
        {
          users_table: null,
          sessions_table: null,
          reset_table: null,
        },
      ]);

      await runMigrations({
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
        NODE_ENV: 'production',
        DATABASE_URL: tempDatabaseUrl,
      });

      expect(await queryIdentityTables(migrationDataSource)).toEqual([
        {
          users_table: 'users',
          sessions_table: 'sessions',
          reset_table: 'password_reset_tokens',
        },
      ]);

      const reappliedMigrations = await migrationDataSource.query<
        Array<{ count: number }>
      >(`SELECT COUNT(*)::int AS count FROM "migrations"`);
      expect(reappliedMigrations).toEqual([{ count: applied.length }]);
    } finally {
      try {
        if (migrationDataSource?.isInitialized === true) {
          await migrationDataSource.destroy();
        }
      } finally {
        try {
          await adminClient.query(
            `DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`,
          );
        } finally {
          await adminClient.end();
        }
      }
    }
  });
});
