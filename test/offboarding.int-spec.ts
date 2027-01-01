import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../src/common/access/index.js';
import { MembershipRevocationService } from '../src/modules/organizations/index.js';
import { MemberProjectsService } from '../src/modules/projects/index.js';
import { MemberAssignmentsService } from '../src/modules/tasks/index.js';
import { MemberTeamsService } from '../src/modules/teams/index.js';
import { failActivity, readProjectActivity } from './support/activity.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import { IdentityClient } from './support/identity-client.js';
import { insertInvitation } from './support/invitations.js';
import {
  countOtherConnections,
  insertDependencies,
  NOTHING_LEFT,
  readEverything,
  readMembership,
  type TestDependencies,
} from './support/offboarding.js';
import {
  insertMembership,
  insertOrganization,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { insertProjectMembership } from './support/projects.js';
import { insertComment } from './support/task-comments.js';
import { insertTask } from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
} from './support/wait-for-lock.js';

const ROLE_PAIRS = ORGANIZATION_ROLES.flatMap((actorRole) =>
  ORGANIZATION_ROLES.map((role) => [actorRole, role] as const),
);

describe('Offboarding', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  /** Who removes, and who creates what the tests need. */
  let ana: TestUser;
  /** Who leaves. */
  let eva: TestUser;
  let organizationId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    eva = await registerUser(client, 'eva');
    organizationId = await insertOrganization(app);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  function join(user: TestUser, role: OrganizationRole): Promise<void> {
    return insertMembership(app, organizationId, user.id, role);
  }

  function remove(actor: TestUser, userId: string): request.Test {
    return client.delete(
      `/organizations/${organizationId}/members/${userId}`,
      actor.token,
    );
  }

  function leave({ token }: TestUser): request.Test {
    return client.post(
      `/organizations/${organizationId}/leave`,
      undefined,
      token,
    );
  }

  async function archive(): Promise<void> {
    await dataSource.query(
      `UPDATE "organizations" SET "archived_at" = now() WHERE "id" = $1`,
      [organizationId],
    );
  }

  /** What eva has in the organization of the test. */
  function readEva(): ReturnType<typeof readMembership> {
    return readMembership(app, organizationId, eva.id);
  }

  async function readStatus({ id }: TestUser): Promise<string | undefined> {
    return (await readMembership(app, organizationId, id)).status;
  }

  function addDependencies(
    options?: Parameters<typeof insertDependencies>[4],
  ): Promise<TestDependencies> {
    return insertDependencies(app, organizationId, eva.id, ana.id, options);
  }

  function departure(
    action: 'member.left' | 'member.removed',
    user: TestUser,
    role: OrganizationRole,
    actor: TestUser,
  ): object {
    return {
      organizationId,
      projectId: null,
      actorUserId: actor.id,
      action,
      resourceType: 'member',
      resourceId: user.id,
      metadata: { role },
    };
  }

  describe('Removing a member', () => {
    it.each(ROLE_PAIRS)('%s removes %s', async (actorRole, role) => {
      await join(ana, actorRole);
      await join(eva, role);
      const isLower = role === 'PROJECT_MANAGER' || role === 'MEMBER';
      const allowed =
        actorRole === 'OWNER' || (actorRole === 'ADMIN' && isLower);

      const response = await remove(ana, eva.id);

      if (allowed) {
        expect(response.status, response.text).toBe(204);
        expect(response.body).toEqual({});
      } else {
        expectError(response, 403, 'INSUFFICIENT_ROLE');
      }
      expect(await readStatus(eva)).toBe(allowed ? 'REVOKED' : 'ACTIVE');
      expect(await readStatus(ana)).toBe('ACTIVE');
      expect(await readProjectActivity(dataSource)).toEqual(
        allowed ? [departure('member.removed', eva, role, ana)] : [],
      );
    });

    it('lets an owner remove themselves only if another active one is left', async () => {
      await join(ana, 'OWNER');
      await insertMembership(app, organizationId, eva.id, 'OWNER', 'REVOKED');
      // Nor does an owner of another organization count.
      const other = await insertOrganization(app);
      await insertMembership(app, other, eva.id, 'OWNER');

      expectError(await remove(ana, ana.id), 409, 'LAST_OWNER');
      expect(await readStatus(ana)).toBe('ACTIVE');

      await join(await registerUser(client, 'leo'), 'OWNER');
      await remove(ana, ana.id).expect(204);
      expect(await readStatus(ana)).toBe('REVOKED');
    });

    it('does not let an admin remove themselves: they have to leave', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'ADMIN');
      expectError(await remove(eva, eva.id), 403, 'INSUFFICIENT_ROLE');
      await leave(eva).expect(204);
    });

    it.each(['OWNER', 'ADMIN'] as const)(
      'answers the same 404 to %s for whoever is not an active member',
      async (role) => {
        await join(ana, role);
        const other = await insertOrganization(app);
        await insertMembership(app, other, ana.id, 'OWNER');
        await insertMembership(app, other, eva.id, 'MEMBER');
        // With a role that an admin cannot remove.
        const revoked = await registerUser(client, 'revoked');
        await insertMembership(
          app,
          organizationId,
          revoked.id,
          'OWNER',
          'REVOKED',
        );

        for (const userId of [
          eva.id,
          revoked.id,
          randomUUID(),
          'probe',
          '%00',
          `${ana.id}0`,
        ]) {
          const response = await remove(ana, userId);
          expectError(response, 404, 'MEMBER_NOT_FOUND');
          expect(response.body).toMatchObject({ message: 'Member not found' });
        }
        expect((await readMembership(app, other, eva.id)).status).toBe(
          'ACTIVE',
        );
        expect(await readProjectActivity(dataSource)).toEqual([]);
      },
    );

    it('cannot be repeated', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'MEMBER');
      await remove(ana, eva.id.toUpperCase()).expect(204);
      expectError(await remove(ana, eva.id), 404, 'MEMBER_NOT_FOUND');
      expect(await readProjectActivity(dataSource)).toEqual([
        departure('member.removed', eva, 'MEMBER', ana),
      ]);
    });

    it('looks at the organization first, then the person, the role and the last owner', async () => {
      const missing = randomUUID();
      await join(ana, 'MEMBER');
      await join(eva, 'OWNER');
      const outsider = await registerUser(client, 'outsider');
      expectError(
        await remove(outsider, missing),
        404,
        'ORGANIZATION_NOT_FOUND',
      );
      expectError(await remove(ana, missing), 403, 'INSUFFICIENT_ROLE');

      await dataSource.query(
        `UPDATE "organization_memberships" SET "role" = 'ADMIN' WHERE "user_id" = $1`,
        [ana.id],
      );
      expectError(await remove(ana, missing), 404, 'MEMBER_NOT_FOUND');
      // Eva is the last owner, but an admin cannot know it.
      expectError(await remove(ana, eva.id), 403, 'INSUFFICIENT_ROLE');
      expectError(await remove(eva, eva.id), 409, 'LAST_OWNER');

      await archive();
      for (const userId of [missing, ana.id, eva.id]) {
        expectError(await remove(eva, userId), 409, 'ORGANIZATION_ARCHIVED');
      }
      const member = await registerUser(client, 'member');
      await join(member, 'MEMBER');
      expectError(await remove(member, missing), 403, 'INSUFFICIENT_ROLE');
      expect(await readStatus(ana)).toBe('ACTIVE');
    });
  });

  describe('Leaving', () => {
    it.each(
      ORGANIZATION_ROLES.flatMap((role) => [
        [role, 'an active', false] as const,
        [role, 'an archived', true] as const,
      ]),
    )('%s leaves %s organization', async (role, _state, archived) => {
      await join(ana, 'OWNER');
      await join(eva, role);
      await addDependencies();
      if (archived) {
        await archive();
      }

      const response = await leave(eva).expect(204);

      expect(response.body).toEqual({});
      expect(await readEva()).toEqual(NOTHING_LEFT);
      expect(await readStatus(ana)).toBe('ACTIVE');
      expect((await readProjectActivity(dataSource)).at(-1)).toEqual(
        departure('member.left', eva, role, eva),
      );
      expectError(await leave(eva), 404, 'ORGANIZATION_NOT_FOUND');
    });

    it.each([
      ['active', false],
      ['archived', true],
    ])(
      'is not for the last owner of an %s organization',
      async (_state, archived) => {
        await join(eva, 'OWNER');
        await join(ana, 'ADMIN');
        await addDependencies();
        if (archived) {
          await archive();
        }
        const before = await readEverything(app);

        expectError(await leave(eva), 409, 'LAST_OWNER');

        expect(await readEverything(app)).toEqual(before);
      },
    );
  });

  describe('What is left', () => {
    beforeEach(async () => {
      await join(ana, 'OWNER');
      await join(eva, 'ADMIN');
    });

    it.each([
      ['removed', 'member.removed'],
      ['gone', 'member.left'],
    ] as const)(
      'takes everything from whoever is %s, and records each fact',
      async (_how, action) => {
        const first = await addDependencies({ role: 'LEAD' });
        const second = await addDependencies({ archived: true });
        const expired = await insertInvitation(app, {
          organizationId,
          invitedByUserId: eva.id,
          role: 'ADMIN',
          expiresAt: 'yesterday',
        });
        // A project without assignments.
        const other = await insertDependencies(
          app,
          organizationId,
          ana.id,
          ana.id,
        );
        await insertProjectMembership(
          app,
          organizationId,
          other.projectId,
          eva.id,
          'VIEWER',
        );

        const actor = action === 'member.left' ? eva : ana;
        await (action === 'member.left' ? leave(eva) : remove(ana, eva.id));

        expect(await readEva()).toEqual(NOTHING_LEFT);
        const facts = await readProjectActivity(dataSource);
        const fact = (
          name: string,
          resourceType: string,
          resourceId: string,
          metadata: object,
          projectId: string | null = null,
        ) => ({
          organizationId,
          projectId,
          actorUserId: actor.id,
          action: name,
          resourceType,
          resourceId,
          metadata,
        });
        const inProject = (name: string, id: string, metadata: object) =>
          fact(name, 'project', id, metadata, id);
        const reason = 'member_offboarded';
        const expected = [
          ...[first, second].flatMap(({ projectId, teamId }) => [
            inProject('project.member_tasks_unassigned', projectId, {
              userId: eva.id,
              count: 3,
              reason,
            }),
            fact('team.member_removed', 'team', teamId, {
              userId: eva.id,
              reason,
            }),
          ]),
          ...[first, second, other].map(({ projectId }) =>
            inProject('project.member_removed', projectId, {
              userId: eva.id,
              reason,
            }),
          ),
          ...[first.invitationId, second.invitationId].map((id) =>
            fact('invitation.revoked', 'invitation', id, {
              role: 'MEMBER',
              reason: 'inviter_offboarded',
            }),
          ),
          fact('invitation.revoked', 'invitation', expired.id, {
            role: 'ADMIN',
            reason: 'inviter_offboarded',
          }),
        ];
        expect(facts).toHaveLength(expected.length + 1);
        expect(facts).toEqual(expect.arrayContaining(expected));
        expect(facts.at(-1)).toEqual(departure(action, eva, 'ADMIN', actor));
      },
    );

    it('dates the revocation when it is saved, not when it began to wait', async () => {
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        // When the lock is about to be released.
        [`UPDATE "organizations" SET "created_at" = clock_timestamp()`],
        () => remove(ana, eva.id),
      );

      expect(response?.status).toBe(204);
      const [row] = await dataSource.query<[{ isLater: boolean }]>(
        `SELECT m."revoked_at" > o."created_at" AS "isLater"
         FROM "organization_memberships" m
         JOIN "organizations" o ON o."id" = m."organization_id"
         WHERE m."user_id" = $1`,
        [eva.id],
      );
      expect(row).toEqual({ isLater: true });
    });

    it('cuts the access of the session that they already had', async () => {
      const { projectId, teamId } = await addDependencies();
      const path = `/organizations/${organizationId}`;
      const paths = [
        path,
        `${path}/members`,
        `${path}/teams/${teamId}`,
        `${path}/projects/${projectId}`,
        `${path}/projects/${projectId}/tasks`,
      ];
      for (const url of paths) {
        await client.get(url, eva.token).expect(200);
      }

      await remove(ana, eva.id).expect(204);

      for (const url of paths) {
        expectError(
          await client.get(url, eva.token),
          404,
          'ORGANIZATION_NOT_FOUND',
        );
      }
      await client.me(eva.token).expect(200);
      const response = await client.get('/organizations', eva.token);
      expect(response.body).toEqual({ items: [], nextCursor: null });
    });

    it('does not touch their other organizations, nor what others have', async () => {
      await addDependencies();
      const other = await insertOrganization(app);
      await insertMembership(app, other, eva.id, 'ADMIN');
      const elsewhere = await insertDependencies(app, other, eva.id, eva.id);
      const mine = await insertDependencies(
        app,
        organizationId,
        ana.id,
        ana.id,
      );
      const before = [
        await readMembership(app, other, eva.id),
        await readMembership(app, organizationId, ana.id),
      ];
      expect(before).toEqual(
        before.map(() => ({
          status: 'ACTIVE',
          assignments: 3,
          projects: 1,
          teams: 1,
          invitations: 1,
        })),
      );

      await remove(ana, eva.id).expect(204);

      expect([
        await readMembership(app, other, eva.id),
        await readMembership(app, organizationId, ana.id),
      ]).toEqual(before);
      await client
        .get(
          `/organizations/${other}/projects/${elsewhere.projectId}`,
          eva.token,
        )
        .expect(200);
      await client
        .get(
          `/organizations/${organizationId}/projects/${mine.projectId}`,
          ana.token,
        )
        .expect(200);
    });

    it('keeps their tasks and comments, with their name', async () => {
      const { projectId } = await addDependencies();
      const taskId = await insertTask(
        app,
        { organizationId, projectId },
        eva.id,
      );
      await insertComment(app, { organizationId }, taskId, eva.id);
      const path = `/organizations/${organizationId}/projects/${projectId}/tasks/${taskId}`;
      const read = async () => [
        (await client.get(path, ana.token).expect(200)).body as object,
        (await client.get(`${path}/comments`, ana.token).expect(200))
          .body as object,
      ];
      const before = await read();
      const author = { userId: eva.id, firstName: 'Ana', lastName: 'García' };
      expect(before).toMatchObject([
        { createdBy: author },
        { items: [{ author }] },
      ]);

      await remove(ana, eva.id).expect(204);

      expect(await read()).toEqual(before);
    });

    it('gives back only the membership to whoever returns', async () => {
      const { projectId } = await addDependencies();
      await remove(ana, eva.id).expect(204);
      const { token } = await insertInvitation(app, {
        organizationId,
        invitedByUserId: ana.id,
        to: 'eva@example.com',
        role: 'MEMBER',
      });

      await client
        .post('/invitations/accept', { token }, eva.token)
        .expect(200);

      expect(await readEva()).toEqual({ ...NOTHING_LEFT, status: 'ACTIVE' });
      await client
        .get(`/organizations/${organizationId}`, eva.token)
        .expect(200);
      expectError(
        await client.get(
          `/organizations/${organizationId}/projects/${projectId}`,
          eva.token,
        ),
        404,
        'PROJECT_NOT_FOUND',
      );
      // And can be removed again.
      await remove(ana, eva.id).expect(204);
      expect(await readEva()).toEqual(NOTHING_LEFT);
    });

    it('makes the same queries whatever the number of projects, teams and invitations', async () => {
      const leo = await registerUser(client, 'leo');
      await join(leo, 'ADMIN');
      await insertDependencies(app, organizationId, leo.id, ana.id);
      for (let count = 0; count < 5; count += 1) {
        await addDependencies();
      }
      const query = vi.spyOn(dataSource, 'query');
      const countQueries = async ({ id }: TestUser): Promise<number> => {
        query.mockClear();
        await remove(ana, id).expect(204);
        return query.mock.calls.length;
      };

      const one = await countQueries(leo);
      expect(await countQueries(eva)).toBe(one);
      // Session, access, the lock and the access again, and the person; two for
      // each of assignments, projects, teams and invitations; the membership,
      // its activity and the one that ends every transaction.
      expect(one).toBe(16);
      expect(await readEva()).toEqual(NOTHING_LEFT);
    });
  });

  it('uses only the connection of the transaction', async () => {
    // Owners, so that the others are counted too.
    const leo = await registerUser(client, 'leo');
    for (const user of [ana, eva, leo]) {
      await join(user, 'OWNER');
    }
    await addDependencies();
    await insertDependencies(app, organizationId, leo.id, ana.id);
    const counts = countOtherConnections(app);

    await remove(ana, eva.id).expect(204);
    await leave(leo).expect(204);

    expect(counts).toEqual([0, 0]);
  });

  describe('All or nothing', () => {
    async function expectNothingSaved(): Promise<void> {
      const before = await readEverything(app);
      for (const call of [() => remove(ana, eva.id), () => leave(eva)]) {
        await call().expect(500);
        expect(await readEverything(app)).toEqual(before);
      }
    }

    beforeEach(async () => {
      await join(ana, 'OWNER');
      await join(eva, 'ADMIN');
      await addDependencies();
    });

    it.each([
      ['project.member_tasks_unassigned'],
      ['project.member_removed'],
      ['team.member_removed'],
      ['invitation.revoked'],
      // The last step of each route.
      ['member.removed', 'member.left'],
    ])('changes nothing if %s cannot be recorded', async (...actions) => {
      failActivity(app, ...actions);
      await expectNothingSaved();
    });

    it.each([
      [
        'the assignments',
        () =>
          vi.spyOn(
            app.get(MemberAssignmentsService, { strict: false }),
            'removeAll',
          ),
      ],
      [
        'the projects',
        () =>
          vi.spyOn(
            app.get(MemberProjectsService, { strict: false }),
            'removeFromAll',
          ),
      ],
      [
        'the teams',
        () =>
          vi.spyOn(
            app.get(MemberTeamsService, { strict: false }),
            'removeFromAll',
          ),
      ],
      [
        'the membership',
        () =>
          vi.spyOn(
            app.get(MembershipRevocationService, { strict: false }),
            'revoke',
          ),
      ],
    ])('changes nothing if %s cannot be removed', async (_step, spyOnStep) => {
      spyOnStep().mockRejectedValue(new Error('step failed'));
      await expectNothingSaved();
    });

    it('changes nothing if the transaction fails at the end', async () => {
      const before = await readEverything(app);
      for (const call of [() => remove(ana, eva.id), () => leave(eva)]) {
        failNextTransaction(app);
        await call().expect(500);
        expect(await readEverything(app)).toEqual(before);
      }
    });
  });

  describe('Simultaneous changes', () => {
    /** Both wait for the organization, and get it in that order. */
    async function race(
      ...calls: [() => request.Test, () => request.Test]
    ): Promise<[request.Response, request.Response]> {
      const [first, second] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        ...calls,
      );
      if (first === undefined || second === undefined) {
        throw new Error('Two responses were expected');
      }
      return [first, second];
    }

    it.each([
      ['leave', () => leave(ana), () => leave(eva)],
      ['leave, the other way around', () => leave(eva), () => leave(ana)],
      [
        'leave and remove themselves',
        () => leave(ana),
        () => remove(eva, eva.id),
      ],
    ])('keep an owner if the only two %s', async (_how, one, another) => {
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');

      const [first, second] = await race(one, another);

      expect(first.status, first.text).toBe(204);
      expectError(second, 409, 'LAST_OWNER');
      expect([await readStatus(ana), await readStatus(eva)].sort()).toEqual([
        'ACTIVE',
        'REVOKED',
      ]);
    });

    it('keep an owner if the only two remove each other', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');

      const [first, second] = await race(
        () => remove(ana, eva.id),
        () => remove(eva, ana.id),
      );

      expect(first.status, first.text).toBe(204);
      expectError(second, 404, 'ORGANIZATION_NOT_FOUND');
      expect(await readStatus(ana)).toBe('ACTIVE');
    });

    it('remove a person only once', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'MEMBER');

      const [first, second] = await race(
        () => leave(eva),
        () => remove(ana, eva.id),
      );

      expect(first.status, first.text).toBe(204);
      expectError(second, 404, 'MEMBER_NOT_FOUND');
      expect(await readProjectActivity(dataSource)).toEqual([
        departure('member.left', eva, 'MEMBER', eva),
      ]);
    });

    it('are decided with the role saved while waiting', async () => {
      await join(ana, 'ADMIN');
      await join(eva, 'MEMBER');

      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [
          `UPDATE "organization_memberships" SET "role" = 'ADMIN' WHERE "user_id" = '${eva.id}'`,
        ],
        () => remove(ana, eva.id),
      );

      expectError(response, 403, 'INSUFFICIENT_ROLE');
      expect(await readStatus(eva)).toBe('ACTIVE');
    });

    describe('with a write about the person, or by them', () => {
      let existing: TestDependencies;
      let path: string;

      interface Write {
        readonly send: () => request.Test;
        /** If it goes before the removal. */
        readonly status: number;
        /** If it goes after it. */
        readonly error: readonly [status: number, code: string];
      }

      beforeEach(async () => {
        await join(ana, 'OWNER');
        await join(eva, 'ADMIN');
        existing = await addDependencies();
        path = `/organizations/${organizationId}`;
      });

      const WRITES: ReadonlyArray<
        readonly [name: string, prepare: () => Promise<Write>]
      > = [
        [
          'assigns them a task',
          async () => {
            const taskId = await insertTask(app, existing, ana.id);
            return {
              send: () =>
                client.put(
                  `${path}/projects/${existing.projectId}/tasks/${taskId}/assignees/${eva.id}`,
                  undefined,
                  ana.token,
                ),
              status: 200,
              error: [409, 'ASSIGNEE_NOT_ELIGIBLE'],
            };
          },
        ],
        [
          'adds them to a project',
          async () => {
            const { projectId } = await insertDependencies(
              app,
              organizationId,
              ana.id,
              ana.id,
            );
            return {
              send: () =>
                client.put(
                  `${path}/projects/${projectId}/members/${eva.id}`,
                  { role: 'CONTRIBUTOR' },
                  ana.token,
                ),
              status: 200,
              error: [404, 'MEMBER_NOT_FOUND'],
            };
          },
        ],
        [
          'adds them to a team',
          async () => {
            const { teamId } = await insertDependencies(
              app,
              organizationId,
              ana.id,
              ana.id,
            );
            return {
              send: () =>
                client.put(
                  `${path}/teams/${teamId}/members/${eva.id}`,
                  { isLead: false },
                  ana.token,
                ),
              status: 200,
              error: [404, 'MEMBER_NOT_FOUND'],
            };
          },
        ],
        [
          'is their comment',
          () =>
            Promise.resolve({
              send: () =>
                client.post(
                  `${path}/projects/${existing.projectId}/tasks/${existing.taskIds[0] ?? ''}/comments`,
                  { content: 'Bye' },
                  eva.token,
                ),
              status: 201,
              error: [404, 'ORGANIZATION_NOT_FOUND'],
            }),
        ],
        [
          'is their invitation',
          () =>
            Promise.resolve({
              send: () =>
                client.post(
                  `${path}/invitations`,
                  { email: 'new@example.com', role: 'MEMBER' },
                  eva.token,
                ),
              status: 201,
              error: [404, 'ORGANIZATION_NOT_FOUND'],
            }),
        ],
        [
          'is their new project',
          () =>
            Promise.resolve({
              send: () =>
                client.post(`${path}/projects`, { name: 'Last' }, eva.token),
              status: 201,
              error: [404, 'ORGANIZATION_NOT_FOUND'],
            }),
        ],
      ];

      it.each(WRITES)('that %s just before', async (_name, prepare) => {
        const { send, status } = await prepare();

        const [written, removed] = await race(send, () => remove(ana, eva.id));

        expect(written.status, written.text).toBe(status);
        expect(removed.status, removed.text).toBe(204);
        expect(await readEva()).toEqual(NOTHING_LEFT);
      });

      it.each(WRITES)('that %s just after', async (_name, prepare) => {
        const { send, error } = await prepare();

        const [removed, written] = await race(() => remove(ana, eva.id), send);

        expect(removed.status, removed.text).toBe(204);
        expectError(written, ...error);
        expect(await readEva()).toEqual(NOTHING_LEFT);
        const [{ comments, projects }] = await dataSource.query<
          [{ comments: number; projects: number }]
        >(
          `SELECT
             (SELECT count(*)::int FROM "task_comments") AS "comments",
             (SELECT count(*)::int FROM "projects" WHERE "created_by_user_id" = $1) AS "projects"`,
          [eva.id],
        );
        expect({ comments, projects }).toEqual({ comments: 0, projects: 0 });
      });
    });
  });

  it('is documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    expect(
      describePath(
        document,
        '/organizations/{organizationId}/members/{userId}',
      ).find(([method]) => method === 'delete'),
    ).toEqual([
      'delete',
      ['organizationId', 'userId'],
      ['204', '401', '403', '404', '409'],
    ]);
    expect(
      describePath(document, '/organizations/{organizationId}/leave'),
    ).toEqual([
      ['post', ['organizationId'], ['204', '401', '403', '404', '409']],
    ]);
  });
});
