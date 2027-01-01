import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import type { Page } from '../src/common/pagination/index.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import { insertProject, insertProjectMembership } from './support/projects.js';
import { useTestEnv } from './support/test-env.js';

interface ActivityBody {
  id: string;
  projectId: string | null;
  action: string;
}

describe('Project activity', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  let ana: TestUser;
  let organizationId: string;
  let projectId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    organizationId = await insertOrganizationFor(app, ana);
    projectId = await insertProject(app, organizationId, ana.id);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  function path(query = '', project = projectId): string {
    return `/organizations/${organizationId}/projects/${project}/activity${query}`;
  }

  async function list(
    query = '',
    { token } = ana,
    project = projectId,
  ): Promise<Page<ActivityBody>> {
    const response = await client.get(path(query, project), token).expect(200);
    return response.body as Page<ActivityBody>;
  }

  async function insertFact(
    action: string,
    project: string | null,
    createdAt: string,
  ): Promise<void> {
    await dataSource.query(
      `INSERT INTO "activity_logs"
         ("organization_id", "project_id", "action", "resource_type", "resource_id", "created_at")
       VALUES ($1, $2, $3, 'test', $1, $4)`,
      [organizationId, project, action, createdAt],
    );
  }

  it('has the changes of the project, as the activity of the organization shows them', async () => {
    const eva = await registerUser(client, 'eva');
    await insertMembership(app, organizationId, eva.id, 'MEMBER');
    await insertProjectMembership(
      app,
      organizationId,
      projectId,
      eva.id,
      'VIEWER',
    );
    const base = `/organizations/${organizationId}`;
    await client
      .patch(`${base}/projects/${projectId}`, { name: 'X' }, ana.token)
      .expect(200);
    await client
      .delete(`${base}/projects/${projectId}/members/${eva.id}`, ana.token)
      .expect(204);

    const page = await list();

    expect(page.items.map(({ action }) => action)).toEqual([
      'project.member_removed',
      'project.updated',
    ]);
    const ofOrganization = await client
      .get(`${base}/activity`, ana.token)
      .expect(200);
    expect(page).toEqual(ofOrganization.body);
  });

  it('does not have the one of other projects nor of the organization', async () => {
    const other = await insertProject(app, organizationId, ana.id);
    // Alternated, so that a query without the filter would mix them.
    let second = 0;
    for (const turn of ['first', 'second', 'third']) {
      for (const [owner, project] of [
        ['mine', projectId],
        ['other', other],
        ['organization', null],
      ] as const) {
        second += 1;
        await insertFact(
          `${owner}.${turn}`,
          project,
          `2026-01-01 00:00:0${second}Z`,
        );
      }
    }

    const pages = await listPages(list, 2);
    expect(pages.map((items) => items.map(({ action }) => action))).toEqual([
      ['mine.third', 'mine.second'],
      ['mine.first'],
    ]);
    expect(pages.flat().every((item) => item.projectId === projectId)).toBe(
      true,
    );
    // The cursor of another project is only a position.
    const { nextCursor } = await list('?limit=2', ana, other);
    const after = await list(`?cursor=${nextCursor}`);
    expect(after.items.map(({ action }) => action)).toEqual([
      'mine.second',
      'mine.first',
    ]);
  });

  it('can be read by whoever sees the project, also if it is archived', async () => {
    await insertFact('mine.first', projectId, 'now');
    const users: TestUser[] = [ana];
    for (const role of ['LEAD', 'CONTRIBUTOR', 'VIEWER'] as const) {
      const user = await registerUser(client, role.toLowerCase());
      await insertMembership(app, organizationId, user.id, 'MEMBER');
      await insertProjectMembership(
        app,
        organizationId,
        projectId,
        user.id,
        role,
      );
      users.push(user);
    }
    const reader = await registerUser(client, 'reader');
    await insertMembership(app, organizationId, reader.id, 'MEMBER');

    for (const user of users) {
      expect((await list('', user)).items).toHaveLength(1);
    }
    expectError(
      await client.get(path(), reader.token),
      404,
      'PROJECT_NOT_FOUND',
    );
    await dataSource.query(
      `UPDATE "projects" SET "visibility" = 'PUBLIC', "archived_at" = now()`,
    );
    expect((await list('', reader)).items).toHaveLength(1);
    // The one of the organization is still only for owners and admins.
    expectError(
      await client.get(
        `/organizations/${organizationId}/activity`,
        reader.token,
      ),
      403,
      'INSUFFICIENT_ROLE',
    );
  });

  it.each(['?limit=0', '?cursor=probe', '?unexpected=1'])(
    'rejects %s',
    async (query) => {
      expectError(
        await client.get(path(query), ana.token),
        400,
        'VALIDATION_ERROR',
      );
    },
  );

  it('does not make one query for each fact', async () => {
    for (const action of ['a.a', 'b.b', 'c.c']) {
      await insertFact(action, projectId, 'now');
    }
    const query = vi.spyOn(dataSource, 'query');
    expect((await list()).items).toHaveLength(3);
    // The session, the organization, the project and the listing.
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('is in Swagger', async () => {
    expect(
      describePath(
        await readApiDocument(client.server),
        '/organizations/{organizationId}/projects/{projectId}/activity',
      ),
    ).toEqual([
      [
        'get',
        ['cursor', 'limit', 'organizationId', 'projectId'],
        ['200', '400', '401', '404'],
      ],
    ]);
  });
});
