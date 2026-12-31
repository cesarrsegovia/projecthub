import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { OrganizationRole } from '../../src/common/access/index.js';
import type { IdentityClient } from './identity-client.js';

export interface TestUser {
  readonly id: string;
  /** Of its session. */
  readonly token: string;
}

/** Registers an account through the API. */
export async function registerUser(
  client: IdentityClient,
  name: string,
): Promise<TestUser> {
  const token = await client.register({ email: `${name}@example.com` });
  const { body } = (await client.me(token).expect(200)) as {
    body: { id: string };
  };
  return { id: body.id, token };
}

export interface NewTestOrganization {
  readonly name?: string;
  readonly archived?: boolean;
  /** A PostgreSQL date. */
  readonly createdAt?: string;
}

let lastSlug = 0;

/** Straight into the database, without activity or rate limits. */
export async function insertOrganization(
  app: INestApplication,
  {
    name = 'Acme',
    archived = false,
    createdAt = 'now',
  }: NewTestOrganization = {},
): Promise<string> {
  const [{ id }] = await app.get(DataSource).query<[{ id: string }]>(
    `INSERT INTO "organizations" ("name", "slug", "archived_at", "created_at")
     VALUES ($1, $2, CASE WHEN $3 THEN now() END, $4)
     RETURNING "id"`,
    [name, `test-${(lastSlug += 1)}`, archived, createdAt],
  );
  return id;
}

export async function insertMembership(
  app: INestApplication,
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  status: 'ACTIVE' | 'REVOKED' = 'ACTIVE',
  /** A PostgreSQL date. */
  joinedAt = 'now',
): Promise<void> {
  await app.get(DataSource).query(
    `INSERT INTO "organization_memberships"
       ("organization_id", "user_id", "role", "status", "revoked_at", "joined_at")
     VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'REVOKED' THEN now() END, $5)`,
    [organizationId, userId, role, status, joinedAt],
  );
}

/** An organization with `user` as an active member. */
export async function insertOrganizationFor(
  app: INestApplication,
  user: TestUser,
  role: OrganizationRole = 'OWNER',
  organization?: NewTestOrganization,
): Promise<string> {
  const id = await insertOrganization(app, organization);
  await insertMembership(app, id, user.id, role);
  return id;
}
