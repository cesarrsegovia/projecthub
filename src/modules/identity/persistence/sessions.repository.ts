import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthenticatedUser } from '../../../common/access/index.js';

const IS_VALID = `s."revoked_at" IS NULL
           AND s."expires_at" > now()
           AND s."created_at" + interval '30 days' > now()`;

/** Every date comes from the clock of the database, never from the API's. */
@Injectable()
export class SessionsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async insert(
    manager: EntityManager,
    userId: string,
    tokenHash: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO "sessions" ("user_id", "token_hash", "expires_at")
       VALUES ($1, $2, now() + interval '7 days')`,
      [userId, tokenHash],
    );
  }

  async revokeByTokenHash(
    manager: EntityManager,
    tokenHash: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "sessions" SET "revoked_at" = now()
       WHERE "token_hash" = $1 AND "revoked_at" IS NULL`,
      [tokenHash],
    );
  }

  async revokeById(sessionId: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE "sessions" SET "revoked_at" = now()
       WHERE "id" = $1 AND "revoked_at" IS NULL`,
      [sessionId],
    );
  }

  /** Every session of the user, except `keptSessionId` if there is one. */
  async revokeAll(
    manager: EntityManager,
    userId: string,
    keptSessionId?: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "sessions" SET "revoked_at" = now()
       WHERE "user_id" = $1
         AND "revoked_at" IS NULL
         AND "id" IS DISTINCT FROM $2::uuid`,
      [userId, keptSessionId ?? null],
    );
  }

  /** Does not check the status of the user, nor extends the session. */
  async isValid(manager: EntityManager, sessionId: string): Promise<boolean> {
    const sessions = await manager.query<unknown[]>(
      `SELECT 1 FROM "sessions" s WHERE s."id" = $1 AND ${IS_VALID}`,
      [sessionId],
    );
    return sessions.length > 0;
  }

  async deleteExpired(manager: EntityManager, userId: string): Promise<void> {
    await manager.query(
      `DELETE FROM "sessions"
       WHERE "user_id" = $1
         AND LEAST("expires_at", "created_at" + interval '30 days') <= now()`,
      [userId],
    );
  }

  /**
   * Finds the user of a valid session and extends it: 7 days from now, and no
   * more than 30 since it was created. It writes at most once a day.
   *
   * The UPDATE repeats the conditions on "sessions" because, if it has to wait
   * for another change of the row, PostgreSQL checks them again on the new
   * values: it cannot revive a session revoked in the meantime.
   */
  async resolveAndRenew(
    tokenHash: string,
  ): Promise<AuthenticatedUser | undefined> {
    const [session] = await this.dataSource.query<AuthenticatedUser[]>(
      `WITH "valid" AS (
         SELECT
           s."id",
           s."user_id",
           LEAST(now() + interval '7 days', s."created_at" + interval '30 days') AS "renewed_until"
         FROM "sessions" s
         JOIN "users" u ON u."id" = s."user_id"
         WHERE s."token_hash" = $1
           AND ${IS_VALID}
           AND u."status" = 'ACTIVE'
       ), "renewed" AS (
         UPDATE "sessions" s
         SET "expires_at" = v."renewed_until"
         FROM "valid" v
         WHERE s."id" = v."id"
           AND s."revoked_at" IS NULL
           AND s."expires_at" > now()
           AND v."renewed_until" > s."expires_at" + interval '1 day'
       )
       SELECT "id" AS "sessionId", "user_id" AS "userId" FROM "valid"`,
      [tokenHash],
    );
    return session;
  }
}
