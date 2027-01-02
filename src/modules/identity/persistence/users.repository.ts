import { Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
import type { UserProfile } from '../application/identity.types.js';
import { ANONYMOUS_NAME } from '../domain/anonymous-user.js';

export interface NewUser {
  readonly email: string;
  readonly passwordHash: string;
  readonly firstName: string;
  readonly lastName: string;
}

/** Only the names that are present are saved. */
export interface NameChanges {
  readonly firstName?: string | undefined;
  readonly lastName?: string | undefined;
}

export interface Credentials {
  readonly userId: string;
  readonly passwordHash: string;
}

export interface UserWithPasswordHash extends UserProfile {
  readonly passwordHash: string;
}

const USER_PROFILE_COLUMNS: Readonly<Record<keyof UserProfile, string>> = {
  id: 'id',
  email: 'email',
  firstName: 'first_name',
  lastName: 'last_name',
};

export function profileColumns(tableAlias?: string): string {
  const prefix = tableAlias === undefined ? '' : `${tableAlias}.`;
  return Object.entries(USER_PROFILE_COLUMNS)
    .map(([property, column]) =>
      column === property
        ? `${prefix}"${column}"`
        : `${prefix}"${column}" AS "${property}"`,
    )
    .join(', ');
}

export function isEmailTakenError(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    'constraint' in error &&
    error.constraint === 'uq_users_email_lower'
  );
}

@Injectable()
export class UsersRepository {
  constructor(private readonly dataSource: DataSource) {}

  async insertActive(
    manager: EntityManager,
    user: NewUser,
  ): Promise<UserProfile> {
    const [profile] = await manager.query<[UserProfile]>(
      `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       RETURNING ${profileColumns()}`,
      [user.email, user.passwordHash, user.firstName, user.lastName],
    );
    return profile;
  }

  /**
   * One statement that writes only the columns received, so that simultaneous
   * changes of different names are both kept. The caller must provide at least
   * one name. If it has to wait for another change of the user, PostgreSQL
   * checks the status again.
   */
  async updateActiveNames(
    userId: string,
    { firstName, lastName }: NameChanges,
  ): Promise<UserProfile | undefined> {
    const parameters = [userId];
    const assignments: string[] = [];
    for (const [column, value] of [
      ['first_name', firstName],
      ['last_name', lastName],
    ] as const) {
      if (value !== undefined) {
        parameters.push(value);
        assignments.push(`"${column}" = $${parameters.length}`);
      }
    }
    const [[profile]] = await this.dataSource.query<[UserProfile[], number]>(
      `UPDATE "users" SET ${assignments.join(', ')}
       WHERE "id" = $1 AND "status" = 'ACTIVE'
       RETURNING ${profileColumns()}`,
      parameters,
    );
    return profile;
  }

  async findActiveCredentials(
    normalizedEmail: string,
  ): Promise<Credentials | undefined> {
    const [credentials] = await this.dataSource.query<Credentials[]>(
      `SELECT "id" AS "userId", "password_hash" AS "passwordHash"
       FROM "users"
       WHERE lower("email") = $1 AND "status" = 'ACTIVE'`,
      [normalizedEmail],
    );
    return credentials;
  }

  async findActiveWithPasswordHash(
    userId: string,
  ): Promise<UserWithPasswordHash | undefined> {
    const [user] = await this.dataSource.query<UserWithPasswordHash[]>(
      `SELECT ${profileColumns()}, "password_hash" AS "passwordHash"
       FROM "users"
       WHERE "id" = $1 AND "status" = 'ACTIVE'`,
      [userId],
    );
    return user;
  }

  async findActiveProfile(userId: string): Promise<UserProfile | undefined> {
    const [profile] = await this.dataSource.query<UserProfile[]>(
      `SELECT ${profileColumns()}
       FROM "users"
       WHERE "id" = $1 AND "status" = 'ACTIVE'`,
      [userId],
    );
    return profile;
  }

  /** Without locking it. Inside a transaction, pass its `manager`. */
  async findActiveByEmail(
    normalizedEmail: string,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<UserProfile | undefined> {
    const [profile] = await executor.query<UserProfile[]>(
      `SELECT ${profileColumns()}
       FROM "users"
       WHERE lower("email") = $1 AND "status" = 'ACTIVE'`,
      [normalizedEmail],
    );
    return profile;
  }

  /** Whatever their status. Inside a transaction, pass its `manager`. */
  async findProfiles(
    userIds: readonly string[],
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<UserProfile[]> {
    return executor.query<UserProfile[]>(
      `SELECT ${profileColumns()}
       FROM "users"
       WHERE "id" = ANY($1::uuid[])`,
      [userIds],
    );
  }

  /**
   * Waits for whoever is changing the user and then reads the saved values.
   * The lock lasts until the end of the transaction. The caller checks the
   * password.
   */
  async lockActiveWithPasswordHash(
    manager: EntityManager,
    userId: string,
  ): Promise<UserWithPasswordHash | undefined> {
    const [user] = await manager.query<UserWithPasswordHash[]>(
      `SELECT ${profileColumns()}, "password_hash" AS "passwordHash"
       FROM "users"
       WHERE "id" = $1 AND "status" = 'ACTIVE'
       FOR UPDATE`,
      [userId],
    );
    return user;
  }

  async lockActiveByEmail(
    manager: EntityManager,
    normalizedEmail: string,
  ): Promise<UserProfile | undefined> {
    const [profile] = await manager.query<UserProfile[]>(
      `SELECT ${profileColumns()}
       FROM "users"
       WHERE lower("email") = $1 AND "status" = 'ACTIVE'
       FOR UPDATE`,
      [normalizedEmail],
    );
    return profile;
  }

  /** For a login, whose answer is the profile: it never carries the hash. */
  async lockActiveIfPasswordHashIs(
    manager: EntityManager,
    userId: string,
    passwordHash: string,
  ): Promise<UserProfile | undefined> {
    const [profile] = await manager.query<UserProfile[]>(
      `SELECT ${profileColumns()}
       FROM "users"
       WHERE "id" = $1 AND "status" = 'ACTIVE' AND "password_hash" = $2
       FOR UPDATE`,
      [userId, passwordHash],
    );
    return profile;
  }

  /**
   * False if the account is not active, also if it stops being so while this
   * waits. Until the transaction ends, it only makes wait whoever locks the user
   * to change them: several of these can go on at once.
   */
  async lockIfActive(manager: EntityManager, userId: string): Promise<boolean> {
    const users = await manager.query<unknown[]>(
      `SELECT 1 FROM "users"
       WHERE "id" = $1 AND "status" = 'ACTIVE'
       FOR KEY SHARE`,
      [userId],
    );
    return users.length > 0;
  }

  /** The caller must have locked the user. */
  async setPasswordHash(
    manager: EntityManager,
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "users" SET "password_hash" = $2
       WHERE "id" = $1`,
      [userId, passwordHash],
    );
  }

  /**
   * Replaces every personal data, for good. The caller must have locked the
   * user.
   */
  async anonymize(
    manager: EntityManager,
    userId: string,
    anonymousEmail: string,
  ): Promise<void> {
    // Not `now()`, the time when the transaction began: it may have waited.
    await manager.query(
      `UPDATE "users"
       SET "email" = $2,
           "first_name" = $3,
           "last_name" = $4,
           "password_hash" = NULL,
           "status" = 'ANONYMIZED',
           "anonymized_at" = clock_timestamp()
       WHERE "id" = $1`,
      [
        userId,
        anonymousEmail,
        ANONYMOUS_NAME.firstName,
        ANONYMOUS_NAME.lastName,
      ],
    );
  }
}
