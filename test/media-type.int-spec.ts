import { request as sendRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import { registerUser, type TestUser } from './support/organizations.js';
import { insertProjectFor } from './support/projects.js';
import { insertTask } from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';

interface Answer {
  readonly status: number | undefined;
  readonly body: Record<string, unknown>;
}

const NEW_NAME = '{"name":"Changed"}';
const UNSUPPORTED = {
  statusCode: 415,
  code: 'UNSUPPORTED_MEDIA_TYPE',
  message: 'The body must be application/json',
};

describe('Media type of the body', () => {
  useTestEnv();

  let app: INestApplication;
  let ana: TestUser;
  /** Every field of its `PATCH` is optional. */
  let projectPath: string;

  beforeEach(async () => {
    app = await createApp();
    await app.listen(0);
    ana = await registerUser(new IdentityClient(app), 'ana');
    const ids = await insertProjectFor(app, ana, 'FULL');
    projectPath = `/organizations/${ids.organizationId}/projects/${ids.projectId}`;
  });

  afterEach(async () => {
    await app.close();
  });

  /** Sends only these headers: `supertest` would add a type of its own. */
  function send(
    method: string,
    path: string,
    headers: Record<string, string> = {},
    body = '',
  ): Promise<Answer> {
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    return new Promise((resolve, reject) => {
      const call = sendRequest(
        { port, method, path, headers, agent: false },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk: string) => (text += chunk));
          response.on('end', () => {
            resolve({
              status: response.statusCode,
              body: (text === '' ? {} : JSON.parse(text)) as Answer['body'],
            });
          });
        },
      );
      call.on('error', reject);
      call.end(body);
    });
  }

  function asAna(headers: Record<string, string> = {}): Record<string, string> {
    return {
      Origin: DEFAULT_APP_URL,
      Cookie: `${SESSION_COOKIE}=${ana.token}`,
      ...headers,
    };
  }

  function patchProject(
    headers: Record<string, string>,
    body = NEW_NAME,
  ): Promise<Answer> {
    return send(
      'PATCH',
      projectPath,
      asAna({ 'Content-Length': String(Buffer.byteLength(body)), ...headers }),
      body,
    );
  }

  async function readName(): Promise<unknown> {
    const [project] = await app
      .get(DataSource)
      .query<Array<{ name: string }>>('SELECT "name" FROM "projects"');
    return project?.name;
  }

  function withoutRequestId({ body }: Answer): unknown {
    const { requestId, ...rest } = body;
    expect(requestId).toEqual(expect.any(String));
    return rest;
  }

  it.each([
    'text/plain',
    'text/plain;charset=UTF-8',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
    'application/octet-stream',
    // The API does not give a meaning of their own to these formats.
    'application/problem+json',
    'application/merge-patch+json',
    'text/json',
    'application/jsonp',
    'application/*',
    'json',
    'not a type',
    '',
  ])('rejects %j, and saves nothing', async (type) => {
    const answer = await patchProject({ 'Content-Type': type });
    expect(answer.status).toBe(415);
    expect(withoutRequestId(answer)).toEqual(UNSUPPORTED);
    expect(await readName()).toBe('Apollo');
  });

  it('rejects a body without a type', async () => {
    const answer = await patchProject({});
    expect(answer.status).toBe(415);
    expect(withoutRequestId(answer)).toEqual(UNSUPPORTED);
    expect(await readName()).toBe('Apollo');
  });

  it('rejects a body whose length is not announced', async () => {
    const answer = await send(
      'PATCH',
      projectPath,
      asAna({ 'Content-Type': 'text/plain', 'Transfer-Encoding': 'chunked' }),
      NEW_NAME,
    );
    expect(answer.status).toBe(415);
    expect(withoutRequestId(answer)).toEqual(UNSUPPORTED);
  });

  // `Transfer-Encoding` announces a body: only reading it tells that it is
  // empty.
  it('rejects an empty body whose length is not announced', async () => {
    const answer = await send(
      'PATCH',
      projectPath,
      asAna({ 'Content-Type': 'text/plain', 'Transfer-Encoding': 'chunked' }),
    );
    expect(answer.status).toBe(415);
    expect(withoutRequestId(answer)).toEqual(UNSUPPORTED);
  });

  it.each([
    'application/json',
    'application/json; charset=utf-8',
    'APPLICATION/JSON;charset="UTF-8"',
    'application/json;',
  ])('accepts %j', async (type) => {
    const { status } = await patchProject({ 'Content-Type': type });
    expect(status).toBe(200);
    expect(await readName()).toBe('Changed');
  });

  it('rejects JSON in a charset that it does not read', async () => {
    const answer = await patchProject({
      'Content-Type': 'application/json; charset=latin1',
    });
    expect(answer.status).toBe(415);
    expect(answer.body).toMatchObject({
      statusCode: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
    expect(await readName()).toBe('Apollo');
  });

  it.each([
    {},
    { 'Content-Length': '0' },
    { 'Content-Length': '0', 'Content-Type': 'text/plain' },
    { 'Content-Length': '0', 'Content-Type': 'application/json' },
    { 'Content-Length': '00', 'Content-Type': 'text/plain' },
  ] as Array<Record<string, string>>)(
    'does not ask for a type without a body: %j',
    async (headers) => {
      expect((await send('PATCH', projectPath, asAna(headers))).status).toBe(
        200,
      );
      expect((await send('GET', projectPath, asAna(headers))).status).toBe(200);
      expect((await send('POST', '/auth/logout', asAna(headers))).status).toBe(
        204,
      );
    },
  );

  // Whoever asks learns nothing from it, not even if the route exists.
  it('answers the same whatever the route, the session and the access', async () => {
    const ids = await insertProjectFor(app, ana, 'VIEWER');
    const eva = await registerUser(new IdentityClient(app), 'eva');
    const project = `/organizations/${ids.organizationId}/projects/${ids.projectId}`;
    const task = `${project}/tasks/${await insertTask(app, ids, ana.id)}`;
    const text = { 'Content-Type': 'text/plain' };
    const evaCookie = `${SESSION_COOKIE}=${eva.token}`;

    for (const [method, path] of [
      ['POST', '/auth/login'],
      ['POST', '/auth/logout'],
      ['PATCH', '/me'],
      ['GET', '/me'],
      ['GET', '/health/live'],
      ['PATCH', project],
      ['POST', `${project}/archive`],
      ['DELETE', task],
      ['POST', '/does-not-exist'],
    ] as const) {
      for (const headers of [
        asAna(text),
        asAna({ ...text, Cookie: evaCookie }),
        { ...text, Origin: DEFAULT_APP_URL },
        { ...text, Origin: 'https://evil.example' },
      ]) {
        const answer = await send(
          method,
          path,
          { ...headers, 'Content-Length': '1' },
          'a',
        );
        expect(withoutRequestId(answer), `${method} ${path}`).toEqual(
          UNSUPPORTED,
        );
      }
    }
  });
});
