import type { Server } from 'node:http';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  Post,
  Res,
  type INestApplication,
  type NestApplicationOptions,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Type } from 'class-transformer';
import { IsInt, IsString, Min, MinLength } from 'class-validator';
import type { Response } from 'express';
import { Logger } from 'nestjs-pino';
import request from 'supertest';
import { QueryFailedError } from 'typeorm';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp, createApp } from '../src/app.setup.js';
import { MALFORMED_JSON_MESSAGE } from '../src/common/logging/index.js';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class TestPayloadDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  priority!: number;
}

@Injectable()
class ProbeService {
  format(dto: TestPayloadDto): {
    name: string;
    priority: number;
    isDtoInstance: boolean;
  } {
    return {
      name: dto.name,
      priority: dto.priority,
      isDtoInstance: dto instanceof TestPayloadDto,
    };
  }
}

@Controller('test-probes')
class ProbeController {
  constructor(
    private readonly probeService: ProbeService,
    private readonly logger: Logger,
  ) {}

  @Post('echo')
  @HttpCode(200)
  echo(@Body() dto: TestPayloadDto): {
    name: string;
    priority: number;
    isDtoInstance: boolean;
  } {
    return this.probeService.format(dto);
  }

  @Get('crash')
  crash(): never {
    throw new Error('Unexpected secret internal failure');
  }

  @Get('db-error')
  dbError(): never {
    const driverErr = Object.assign(
      new Error(
        'duplicate key value violates unique constraint "UQ_users_email" for "ana.ficticia@example.com"\nDETAIL: Key (email)=(ana.ficticia@example.com)',
      ),
      {
        code: '23505',
        detail: 'Key (email)=(ana.ficticia@example.com) already exists.',
        constraint: 'UQ_users_email',
        table: 'users',
        column: 'email',
      },
    );
    const queryFailed = new QueryFailedError(
      'INSERT INTO "users" ("email", "password_hash") VALUES ($1, $2)',
      [
        'ana.ficticia@example.com',
        '$2b$12$FictitiousHashShouldNeverBeLogged00',
      ],
      driverErr,
    );
    this.logger.error(
      { err: queryFailed },
      'Direct service log before throwing',
      ProbeController.name,
    );
    this.logger.error('Direct string and error call', queryFailed);
    this.logger.error({ error: queryFailed });
    throw new Error('Database operation failed', { cause: queryFailed });
  }

  @Get('cookie')
  withCookie(@Res({ passthrough: true }) res: Response): { ok: boolean } {
    res.setHeader('Set-Cookie', 'refresh_token=super-secret-cookie; HttpOnly');
    return { ok: true };
  }
}

@Module({
  controllers: [ProbeController],
  providers: [ProbeService],
})
class ProbeModule {}

function parseJsonLogs(
  lines: readonly string[],
): Array<Record<string, unknown>> {
  const parsed: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    try {
      const value: unknown = JSON.parse(line);
      if (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value)
      ) {
        parsed.push(value as Record<string, unknown>);
      }
    } catch {
      // Ignore non-JSON lines if any
    }
  }
  return parsed;
}

describe('Application skeleton integration', () => {
  const originalEnv = { ...process.env };
  let app: INestApplication | undefined;
  let stdoutSpy: MockInstance | undefined;
  let logLines: string[] = [];

  beforeEach(() => {
    logLines = [];
    stdoutSpy = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array): boolean => {
        const text =
          typeof chunk === 'string'
            ? chunk
            : Buffer.from(chunk).toString('utf8');
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (trimmed.length > 0) {
            logLines.push(trimmed);
          }
        }
        return true;
      });

    process.env['NODE_ENV'] = 'test';
    process.env['PORT'] = '3000';
    process.env['LOG_LEVEL'] = 'info';
    process.env['DATABASE_URL'] = inject('databaseUrl');
  });

  afterEach(async () => {
    if (app !== undefined) {
      await app.close();
      app = undefined;
    }
    stdoutSpy?.mockRestore();
    stdoutSpy = undefined;
    process.env = { ...originalEnv };
  });

  async function bootTestApp(): Promise<Server> {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ProbeModule],
    }).compile();

    const appOptions: Readonly<NestApplicationOptions> = {
      bufferLogs: true,
    };
    app = moduleRef.createNestApplication(appOptions);
    configureApp(app);
    await app.init();
    return app.getHttpServer() as Server;
  }

  it('GET /health/live responds 200, returns x-request-id, and strips query strings from logs', async () => {
    const server = await bootTestApp();
    logLines.length = 0;

    const response = await request(server)
      .get('/health/live?token=SensitiveQueryToken99&filter=active')
      .set(
        'Referer',
        'https://app.projecthub.local/reset-password?token=SensitiveRefererToken88&step=2',
      )
      .expect(200);

    const requestId = response.headers['x-request-id'];
    expect(typeof requestId).toBe('string');
    expect(requestId).toMatch(UUID_V4_REGEX);
    expect(response.body).toMatchObject({ status: 'ok' });

    const records = parseJsonLogs(logLines);
    const reqLogs = records.filter((record) => {
      const req = record['req'] as { id?: string } | undefined;
      return req?.id === requestId && record['res'] !== undefined;
    });

    expect(reqLogs).toHaveLength(1);
    const loggedReq = reqLogs[0]?.['req'] as {
      url?: string;
      headers?: Record<string, unknown>;
    };
    expect(loggedReq.url).toBe('/health/live');
    expect(loggedReq.headers?.['referer']).toBe(
      'https://app.projecthub.local/reset-password',
    );
    expect('query' in loggedReq).toBe(false);
    expect(logLines.join('\n')).not.toContain('SensitiveQueryToken99');
    expect(logLines.join('\n')).not.toContain('SensitiveRefererToken88');
  });

  it('respects valid client x-request-id, replaces invalid or oversized ones, and formats 404 uniformly without query string', async () => {
    const server = await bootTestApp();
    logLines.length = 0;

    const validRes = await request(server)
      .get('/does-not-exist?inviteToken=Secret404QueryToken77&source=mail')
      .set('x-request-id', 'client-req-12345')
      .expect(404);

    expect(validRes.headers['x-request-id']).toBe('client-req-12345');
    expect(validRes.body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Cannot GET /does-not-exist',
      requestId: 'client-req-12345',
    });
    expect(JSON.stringify(validRes.body)).not.toContain(
      'Secret404QueryToken77',
    );
    expect(logLines.join('\n')).not.toContain('Secret404QueryToken77');

    const tooLongId = 'r'.repeat(129);
    const longRes = await request(server)
      .get('/does-not-exist')
      .set('x-request-id', tooLongId)
      .expect(404);

    const replacedLongId = longRes.headers['x-request-id'];
    expect(replacedLongId).not.toBe(tooLongId);
    expect(replacedLongId).toMatch(UUID_V4_REGEX);
    expect((longRes.body as { requestId: string }).requestId).toBe(
      replacedLongId,
    );

    const invalidCharsId = 'bad id with spaces';
    const invalidRes = await request(server)
      .get('/does-not-exist')
      .set('x-request-id', invalidCharsId)
      .expect(404);

    const replacedInvalidId = invalidRes.headers['x-request-id'];
    expect(replacedInvalidId).not.toBe(invalidCharsId);
    expect(replacedInvalidId).toMatch(UUID_V4_REGEX);
    expect((invalidRes.body as { requestId: string }).requestId).toBe(
      replacedInvalidId,
    );
  });

  it('logs exactly one line and sets x-request-id for malformed JSON (400 without body fragments) and oversized payloads (413)', async () => {
    const server = await bootTestApp();
    logLines.length = 0;

    const malformedResponse = await request(server)
      .post('/test-probes/echo')
      .set('x-request-id', 'req-malformed-json')
      .set('Content-Type', 'application/json')
      .send('RawSecretFragmentInMalformedJson777')
      .expect(400);

    expect(malformedResponse.headers['x-request-id']).toBe(
      'req-malformed-json',
    );
    expect(malformedResponse.body).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: MALFORMED_JSON_MESSAGE,
      requestId: 'req-malformed-json',
    });
    expect(JSON.stringify(malformedResponse.body)).not.toContain(
      'RawSecretFragment',
    );

    const malformedLogs = parseJsonLogs(logLines).filter((record) => {
      const req = record['req'] as { id?: string } | undefined;
      return req?.id === 'req-malformed-json';
    });
    expect(malformedLogs).toHaveLength(1);
    expect(logLines.join('\n')).not.toContain(
      'RawSecretFragmentInMalformedJson777',
    );
    expect(logLines.join('\n')).not.toContain('RawSecret');

    logLines.length = 0;
    const oversizedPayload = JSON.stringify({
      name: 'x'.repeat(130_000),
      priority: 1,
    });

    const tooLargeResponse = await request(server)
      .post('/test-probes/echo')
      .set('x-request-id', 'req-payload-413')
      .set('Content-Type', 'application/json')
      .send(oversizedPayload)
      .expect(413);

    expect(tooLargeResponse.headers['x-request-id']).toBe('req-payload-413');
    expect(tooLargeResponse.body).toMatchObject({
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      requestId: 'req-payload-413',
    });

    const tooLargeLogs = parseJsonLogs(logLines).filter((record) => {
      const req = record['req'] as { id?: string } | undefined;
      return req?.id === 'req-payload-413';
    });
    expect(tooLargeLogs).toHaveLength(1);
  });

  it('transforms DTO payloads and rejects unknown properties globally', async () => {
    const server = await bootTestApp();

    const validResponse = await request(server)
      .post('/test-probes/echo')
      .send({ name: 'Alpha', priority: '3' })
      .expect(200);

    expect(validResponse.body).toEqual({
      name: 'Alpha',
      priority: 3,
      isDtoInstance: true,
    });

    const invalidResponse = await request(server)
      .post('/test-probes/echo')
      .set('x-request-id', 'req-dto-bad')
      .send({ name: 'A', priority: 0, extraSecretField: true })
      .expect(400);

    expect(invalidResponse.headers['x-request-id']).toBe('req-dto-bad');
    expect(invalidResponse.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      requestId: 'req-dto-bad',
    });

    const errorFields = (
      invalidResponse.body as {
        details: Array<{ field: string; constraints: string[] }>;
      }
    ).details.map((item) => item.field);
    expect(errorFields).toEqual(
      expect.arrayContaining(['extraSecretField', 'name', 'priority']),
    );
  });

  it('redacts sensitive headers and strips QueryFailedError data across the entire logger and global filter', async () => {
    const server = await bootTestApp();
    logLines.length = 0;

    await request(server)
      .get('/test-probes/cookie')
      .set('x-request-id', 'req-redact-check')
      .set('Authorization', 'Bearer ultra-secret-jwt-token')
      .set('Cookie', 'sid=ultra-secret-session-cookie')
      .expect(200);

    const dbErrResponse = await request(server)
      .get('/test-probes/db-error')
      .set('x-request-id', 'req-qfe-check')
      .expect(500);

    expect(dbErrResponse.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: 'req-qfe-check',
    });

    const rawLogs = logLines.join('\n');
    expect(rawLogs).not.toContain('ultra-secret-jwt-token');
    expect(rawLogs).not.toContain('ultra-secret-session-cookie');
    expect(rawLogs).not.toContain('super-secret-cookie');
    expect(rawLogs).not.toContain('ana.ficticia@example.com');
    expect(rawLogs).not.toContain('$2b$12$FictitiousHashShouldNeverBeLogged00');
    expect(rawLogs).not.toContain('INSERT INTO "users"');

    const parsedRecords = parseJsonLogs(logLines);

    const redactedRequestLog = parsedRecords.find((record) => {
      const req = record['req'] as { id?: string } | undefined;
      return req?.id === 'req-redact-check' && record['res'] !== undefined;
    }) as
      | {
          req: { headers: Record<string, string> };
          res: { headers: Record<string, string> };
        }
      | undefined;

    expect(redactedRequestLog).toBeDefined();
    expect(redactedRequestLog?.req.headers['authorization']).toBe('[REDACTED]');
    expect(redactedRequestLog?.req.headers['cookie']).toBe('[REDACTED]');
    expect(redactedRequestLog?.res.headers['set-cookie']).toBe('[REDACTED]');

    const directServiceLog = parsedRecords.find(
      (record) => record['msg'] === 'Direct service log before throwing',
    ) as { err?: Record<string, unknown> } | undefined;
    expect(directServiceLog?.err).toBeDefined();
    expect(Object.keys(directServiceLog?.err ?? {}).sort()).toEqual(
      [
        'code',
        'column',
        'constraint',
        'message',
        'stack',
        'table',
        'type',
      ].sort(),
    );
    expect(directServiceLog?.err?.['code']).toBe('23505');
    expect(directServiceLog?.err?.['message']).toBe('Database error (23505)');

    const stringAndErrorLog = parsedRecords.find(
      (record) => record['msg'] === 'Direct string and error call',
    ) as { context?: Record<string, unknown> } | undefined;
    expect(stringAndErrorLog?.context?.['type']).toBe('QueryFailedError');
    expect(stringAndErrorLog?.context?.['message']).toBe(
      'Database error (23505)',
    );

    const objectKeyErrorLog = parsedRecords.find(
      (record) => record['error'] !== undefined,
    ) as { error?: Record<string, unknown> } | undefined;
    expect(objectKeyErrorLog?.error?.['type']).toBe('QueryFailedError');
    expect(objectKeyErrorLog?.error?.['message']).toBe(
      'Database error (23505)',
    );

    const filterErrorLog = parsedRecords.find(
      (record) =>
        record['requestId'] === 'req-qfe-check' &&
        record['msg'] === 'Unhandled exception',
    ) as
      | {
          err?: {
            type?: string;
            stack?: string;
            cause?: Record<string, unknown>;
          };
        }
      | undefined;

    expect(filterErrorLog?.err?.stack).toContain('Database operation failed');
    expect(Object.keys(filterErrorLog?.err?.cause ?? {}).sort()).toEqual(
      [
        'code',
        'column',
        'constraint',
        'message',
        'stack',
        'table',
        'type',
      ].sort(),
    );
    expect(filterErrorLog?.err?.cause?.['type']).toBe('QueryFailedError');
    expect(filterErrorLog?.err?.cause?.['code']).toBe('23505');
    expect(filterErrorLog?.err?.cause?.['message']).toBe(
      'Database error (23505)',
    );
  });

  it('serves /docs with x-request-id and a single log line in development, and returns 404 in production', async () => {
    process.env['NODE_ENV'] = 'development';
    const devServer = await bootTestApp();
    logLines.length = 0;

    const docsResponse = await request(devServer)
      .get('/docs')
      .set('x-request-id', 'req-swagger-docs')
      .expect(200);

    expect(docsResponse.headers['x-request-id']).toBe('req-swagger-docs');
    expect(docsResponse.headers['content-type']).toContain('text/html');

    const docsLogs = parseJsonLogs(logLines).filter((record) => {
      const req = record['req'] as { id?: string } | undefined;
      return req?.id === 'req-swagger-docs';
    });
    expect(docsLogs).toHaveLength(1);

    await app?.close();
    app = undefined;

    process.env['NODE_ENV'] = 'production';
    const prodServer = await bootTestApp();
    logLines.length = 0;

    const prodDocsResponse = await request(prodServer)
      .get('/docs')
      .set('x-request-id', 'req-swagger-prod')
      .expect(404);

    expect(prodDocsResponse.headers['x-request-id']).toBe('req-swagger-prod');
    expect(prodDocsResponse.body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Cannot GET /docs',
      requestId: 'req-swagger-prod',
    });
  });

  it('enables graceful shutdown hooks and fails real app startup when an env variable is invalid', async () => {
    const listenersBefore = process.listenerCount('SIGTERM');
    app = await createApp();
    await app.init();
    expect(process.listenerCount('SIGTERM')).toBeGreaterThan(listenersBefore);
    await app.close();
    app = undefined;
    expect(process.listenerCount('SIGTERM')).toBe(listenersBefore);

    process.env['DATABASE_URL'] = 'http://user:SecretPass99@localhost:5433/db';
    let startupError: unknown;
    try {
      await createApp();
    } catch (error: unknown) {
      startupError = error;
    }
    expect(startupError).toBeInstanceOf(Error);
    const message = startupError instanceof Error ? startupError.message : '';
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('SecretPass99');
  });
});
