import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { UserProfile } from '../application/identity.types.js';

/**
 * Every date comes from the clock of the database, never from the API's. The
 * caller must lock the user before any method that receives a `manager`.
 */
@Injectable()
export class PasswordResetTokensRepository {
  constructor(private readonly dataSource: DataSource) {}

  async insert(
    manager: EntityManager,
    userId: string,
    tokenHash: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
       VALUES ($1, $2, now() + interval '30 minutes')`,
      [userId, tokenHash],
    );
  }

  /** The ACTIVE user that a valid token belongs to. Does not consume it. */
  async findOwner(tokenHash: string): Promise<UserProfile | undefined> {
    const [owner] = await this.dataSource.query<UserProfile[]>(
      `SELECT
         u."id",
         u."email",
         u."first_name" AS "firstName",
         u."last_name" AS "lastName"
       FROM "password_reset_tokens" t
       JOIN "users" u ON u."id" = t."user_id"
       WHERE t."token_hash" = $1
         AND t."used_at" IS NULL
         AND t."expires_at" > now()
         AND u."status" = 'ACTIVE'`,
      [tokenHash],
    );
    return owner;
  }

  /** False if the token is no longer valid. */
  async consume(
    manager: EntityManager,
    userId: string,
    tokenHash: string,
  ): Promise<boolean> {
    const [, consumed] = await manager.query<[unknown[], number]>(
      `UPDATE "password_reset_tokens" SET "used_at" = now()
       WHERE "user_id" = $1
         AND "token_hash" = $2
         AND "used_at" IS NULL
         AND "expires_at" > now()`,
      [userId, tokenHash],
    );
    return consumed === 1;
  }

  async invalidateAll(manager: EntityManager, userId: string): Promise<void> {
    await manager.query(
      `UPDATE "password_reset_tokens" SET "used_at" = now()
       WHERE "user_id" = $1 AND "used_at" IS NULL`,
      [userId],
    );
  }

  async deleteExpired(manager: EntityManager, userId: string): Promise<void> {
    await manager.query(
      `DELETE FROM "password_reset_tokens"
       WHERE "user_id" = $1 AND "expires_at" <= now()`,
      [userId],
    );
  }
}
