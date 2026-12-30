import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { captureStdout } from './support/capture-stdout.js';
import { DatabaseProxy } from './support/database-proxy.js';

describe('Health endpoints', () => {
  const originalEnv = { ...process.env };
  let proxy: DatabaseProxy;
  let app: INestApplication;
  let server: Server;
  let stdout: ReturnType<typeof captureStdout>;

  beforeEach(async () => {
    stdout = captureStdout();
    proxy = new DatabaseProxy(inject('databaseUrl'));
    await proxy.start();
    process.env['NODE_ENV'] = 'test';
    process.env['LOG_LEVEL'] = 'info';
    process.env['DATABASE_URL'] = proxy.url;
    app = await createApp();
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterEach(async () => {
    await proxy.stop();
    await app.close();
    stdout.restore();
    process.env = { ...originalEnv };
  });

  it('GET /health/ready responds 200 while the database is available', async () => {
    const response = await request(server).get('/health/ready').expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      details: { database: { status: 'up' } },
    });
  });

  it('reports 503 while the database is down, keeps liveness at 200, and recovers', async () => {
    await request(server).get('/health/ready').expect(200);

    await proxy.stop();
    const down = await request(server)
      .get('/health/ready')
      .set('x-request-id', 'req-ready-down')
      .expect(503);
    expect(down.body).toEqual({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Service Unavailable Exception',
      requestId: 'req-ready-down',
    });
    await request(server).get('/health/live').expect(200);

    const records = stdout.lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    const findLog = (message: string) =>
      records.find((record) => record['msg'] === message);
    // The connection that was idle in the pool when the database went down.
    expect(findLog('Idle database connection lost')?.['err']).toMatchObject({
      message: 'Connection terminated unexpectedly',
    });
    expect(findLog('Database readiness check failed')?.['err']).toMatchObject({
      code: 'ECONNREFUSED',
    });
    // Terminus' own logger would write the raw error message as text.
    expect(stdout.lines.join('\n')).not.toMatch(
      /SELECT 1|Health Check has failed/,
    );

    await proxy.start();
    await request(server).get('/health/ready').expect(200);
  });

  it('documents the 503 with the format it really answers', async () => {
    await proxy.stop();
    const { body } = (await request(server)
      .get('/health/ready')
      .expect(503)) as { body: object };
    const docs = await request(server).get('/docs-json').expect(200);

    expect(docs.body).toMatchObject({
      paths: {
        '/health/ready': {
          get: {
            responses: {
              503: {
                content: {
                  'application/json': {
                    schema: { required: Object.keys(body) },
                  },
                },
              },
            },
          },
        },
      },
    });
  });

  it('reports 503 without hanging when the database stops answering', async () => {
    await request(server).get('/health/ready').expect(200);

    proxy.freeze();
    await request(server).get('/health/ready').timeout(5_000).expect(503);
  });
});
