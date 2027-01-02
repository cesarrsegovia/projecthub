import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { TransactionRunner } from '../../src/common/database/index.js';
import { insertInvitation } from './invitations.js';
import {
  insertProject,
  insertProjectMembership,
  insertProjectTeam,
  type NewTestProject,
  type TestProjectIds,
} from './projects.js';
import { insertAssignment, insertTask } from './tasks.js';
import { insertTeam, insertTeamMembership } from './teams.js';

export interface TestDependencies extends TestProjectIds {
  readonly teamId: string;
  /** Three assigned to the person: the last one is deleted. */
  readonly taskIds: readonly string[];
  readonly invitationId: string;
}

let lastTeam = 0;

/**
 * A private project, with a team and tasks, and an invitation, all of which
 * depend on the membership of `userId`. `createdBy` must be a member too.
 */
export async function insertDependencies(
  app: INestApplication,
  organizationId: string,
  userId: string,
  createdBy: string,
  {
    archived = false,
    role = 'CONTRIBUTOR',
    ...project
  }: NewTestProject & { readonly role?: 'LEAD' | 'CONTRIBUTOR' } = {},
): Promise<TestDependencies> {
  const projectId = await insertProject(app, organizationId, createdBy, {
    archived,
    ...project,
  });
  const ids = { organizationId, projectId };
  await insertProjectMembership(app, organizationId, projectId, userId, role);
  const teamId = await insertTeam(app, organizationId, createdBy, {
    name: `Team ${(lastTeam += 1)}`,
    archived,
  });
  await insertTeamMembership(app, organizationId, teamId, userId);
  await insertProjectTeam(app, organizationId, projectId, teamId);
  const taskIds: string[] = [];
  for (const deleted of [false, false, true]) {
    const taskId = await insertTask(app, ids, createdBy, { deleted });
    await insertAssignment(app, ids, taskId, userId);
    taskIds.push(taskId);
  }
  const { id: invitationId } = await insertInvitation(app, {
    organizationId,
    invitedByUserId: userId,
  });
  return { ...ids, teamId, taskIds, invitationId };
}

export interface SavedMembership {
  /** `undefined` if there has never been one. */
  readonly status: 'ACTIVE' | 'REVOKED' | undefined;
  readonly assignments: number;
  readonly projects: number;
  readonly teams: number;
  /** The pending ones that the person backs. */
  readonly invitations: number;
}

/** What someone who leaves an organization must have. */
export const NOTHING_LEFT: SavedMembership = {
  status: 'REVOKED',
  assignments: 0,
  projects: 0,
  teams: 0,
  invitations: 0,
};

/** The membership and how many things depend on it. */
export async function readMembership(
  app: INestApplication,
  organizationId: string,
  userId: string,
): Promise<SavedMembership> {
  const count = (table: string, column = 'user_id') =>
    `(SELECT count(*)::int FROM "${table}"
      WHERE "organization_id" = $1 AND "${column}" = $2`;
  const [{ status, ...saved }] = await app.get(DataSource).query<
    [
      Omit<SavedMembership, 'status'> & {
        status: 'ACTIVE' | 'REVOKED' | null;
      },
    ]
  >(
    `SELECT
       (SELECT "status" FROM "organization_memberships"
        WHERE "organization_id" = $1 AND "user_id" = $2) AS "status",
       ${count('task_assignments')}) AS "assignments",
       ${count('project_memberships')}) AS "projects",
       ${count('team_memberships')}) AS "teams",
       ${count('invitations', 'invited_by_user_id')}
         AND "status" = 'PENDING') AS "invitations"`,
    [organizationId, userId],
  );
  return { ...saved, status: status ?? undefined };
}

/**
 * From now on, adds to the returned list, for each transaction, how many
 * connections its work asked for besides its own.
 */
export function countOtherConnections(app: INestApplication): number[] {
  const dataSource = app.get(DataSource);
  const transactions = app.get(TransactionRunner, { strict: false });
  const run = transactions.run.bind(transactions);
  const counts: number[] = [];
  vi.spyOn(transactions, 'run').mockImplementation((work) =>
    run(async (manager) => {
      // Any query outside `manager` creates its own query runner.
      const created = vi.spyOn(dataSource, 'createQueryRunner');
      try {
        return await work(manager);
      } finally {
        counts.push(created.mock.calls.length);
        created.mockRestore();
      }
    }),
  );
  return counts;
}

/** Everything that a departure can change, to compare it with what it was. */
export async function readEverything(app: INestApplication): Promise<unknown> {
  const tables = [
    'users',
    'sessions',
    'password_reset_tokens',
    'organizations',
    'organization_memberships',
    'invitations',
    'teams',
    'team_memberships',
    'projects',
    'project_memberships',
    'project_teams',
    'tasks',
    'task_assignments',
    'task_comments',
    'activity_logs',
  ];
  const saved: Record<string, unknown> = {};
  for (const table of tables) {
    saved[table] = await app
      .get(DataSource)
      .query(`SELECT t.* FROM "${table}" t ORDER BY t::text`);
  }
  return saved;
}

/**
 * The columns with text, also inside a `jsonb`, where `text` appears, whatever
 * its case: `table.column`, sorted.
 */
export async function findColumnsWith(
  app: INestApplication,
  text: string,
): Promise<string[]> {
  const dataSource = app.get(DataSource);
  const columns = await dataSource.query<
    Array<{ table: string; column: string }>
  >(
    `SELECT c.table_name AS "table", c.column_name AS "column"
     FROM information_schema.columns c
     JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public'
       AND t.table_type = 'BASE TABLE'
       AND c.data_type NOT IN ('uuid', 'boolean', 'integer', 'date', 'timestamp with time zone')
     ORDER BY 1, 2`,
  );
  const found: string[] = [];
  for (const { table, column } of columns) {
    const [{ count }] = await dataSource.query<[{ count: number }]>(
      `SELECT count(*)::int AS "count" FROM "${table}"
       WHERE strpos(lower("${column}"::text), lower($1)) > 0`,
      [text],
    );
    if (count > 0) {
      found.push(`${table}.${column}`);
    }
  }
  return found;
}

/**
 * What must never be saved, whatever happens at the same time: active
 * memberships of a deleted account, and active organizations without an owner.
 */
export async function readBrokenRules(
  app: INestApplication,
): Promise<{ ghosts: number; withoutOwner: number }> {
  const [broken] = await app
    .get(DataSource)
    .query<[{ ghosts: number; withoutOwner: number }]>(
      `SELECT
         (SELECT count(*)::int
          FROM "organization_memberships" m
          JOIN "users" u ON u."id" = m."user_id"
          WHERE m."status" = 'ACTIVE' AND u."status" = 'ANONYMIZED') AS "ghosts",
         (SELECT count(*)::int
          FROM "organizations" o
          WHERE o."archived_at" IS NULL AND NOT EXISTS (
            SELECT 1 FROM "organization_memberships" m
            WHERE m."organization_id" = o."id"
              AND m."role" = 'OWNER'
              AND m."status" = 'ACTIVE'
          )) AS "withoutOwner"`,
    );
  return broken;
}
