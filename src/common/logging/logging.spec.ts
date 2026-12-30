import { IncomingMessage, type ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { QueryFailedError } from 'typeorm';
import { describe, expect, it } from 'vitest';
import {
  MALFORMED_JSON_MESSAGE,
  resolveRequestId,
  serializeError,
  serializeRequest,
} from './index.js';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMockReqRes(headerValue?: string) {
  const responseHeaders: Record<string, string> = {};
  const socket = new Socket();
  const req: IncomingMessage & {
    id?: unknown;
    originalUrl?: unknown;
    query?: unknown;
  } = new IncomingMessage(socket);
  req.headers =
    headerValue !== undefined ? { 'x-request-id': headerValue } : {};
  req.url = '/projects?secretToken=abc123&page=2';
  req.originalUrl = '/projects?secretToken=abc123&page=2';
  req.method = 'GET';
  req.query = { secretToken: 'abc123', page: '2' };

  const res: Pick<ServerResponse, 'getHeader' | 'setHeader' | 'headersSent'> = {
    headersSent: false,
    getHeader(name: string) {
      return responseHeaders[name.toLowerCase()];
    },
    setHeader(name: string, value: number | string | readonly string[]) {
      responseHeaders[name.toLowerCase()] = String(value);
      return this as unknown as ServerResponse;
    },
  };

  return { req, res, responseHeaders };
}

describe('logging utilities and serializers', () => {
  it('respects a valid client x-request-id and replaces oversized or invalid ones', () => {
    const valid = createMockReqRes('client-req_01.ok');
    expect(resolveRequestId(valid.req, valid.res)).toBe('client-req_01.ok');
    expect(valid.responseHeaders['x-request-id']).toBe('client-req_01.ok');

    const tooLong = createMockReqRes('x'.repeat(129));
    const replacedLong = resolveRequestId(tooLong.req, tooLong.res);
    expect(replacedLong).toMatch(UUID_V4_REGEX);
    expect(tooLong.responseHeaders['x-request-id']).toBe(replacedLong);

    const invalidChars = createMockReqRes('invalid id with spaces');
    const replacedInvalid = resolveRequestId(
      invalidChars.req,
      invalidChars.res,
    );
    expect(replacedInvalid).toMatch(UUID_V4_REGEX);
    expect(invalidChars.responseHeaders['x-request-id']).toBe(replacedInvalid);
  });

  it('serializes request URL without query string and omits req.query', () => {
    const { req } = createMockReqRes('req-url-1');
    req.id = 'req-url-1';

    const serialized = serializeRequest(req);

    expect(serialized.url).toBe('/projects');
    expect('query' in serialized).toBe(false);
    expect(JSON.stringify(serialized)).not.toContain('secretToken');
    expect(JSON.stringify(serialized)).not.toContain('abc123');
  });

  it('serializes QueryFailedError and nested causes keeping only type, message, stack, and code', () => {
    const driverError = Object.assign(
      new Error(
        'duplicate key value violates unique constraint "UQ_users_email"',
      ),
      {
        code: '23505',
        detail: 'Key (email)=(ficticio@example.com) already exists.',
        table: 'users',
      },
    );

    const queryFailed = new QueryFailedError(
      'INSERT INTO "users" ("email", "password_hash") VALUES ($1, $2)',
      ['ficticio@example.com', '$2b$12$FakePasswordHashValue123456'],
      driverError,
    );

    const outerError = Object.assign(
      new Error('User creation failed', { cause: queryFailed }),
      {
        code: 'USER_CREATE_FAILED',
        sensitiveContext: 'ficticio@example.com',
      },
    );

    const serialized = serializeError(outerError);

    expect(Object.keys(serialized).sort()).toEqual(
      ['cause', 'code', 'message', 'stack', 'type'].sort(),
    );
    expect(serialized.type).toBe('Error');
    expect(serialized.code).toBe('USER_CREATE_FAILED');
    expect(serialized.cause).toBeDefined();
    expect(Object.keys(serialized.cause ?? {}).sort()).toEqual(
      ['code', 'message', 'stack', 'type'].sort(),
    );
    expect(serialized.cause?.type).toBe('QueryFailedError');
    expect(serialized.cause?.code).toBe('23505');

    const json = JSON.stringify(serialized);
    expect(json).not.toContain('ficticio@example.com');
    expect(json).not.toContain('$2b$12$FakePasswordHashValue123456');
    expect(json).not.toContain('query');
    expect(json).not.toContain('parameters');
    expect(json).not.toContain('detail');
    expect(json).not.toContain('driverError');
  });

  it('sanitizes malformed JSON body parse errors without leaking body fragments', () => {
    const parseErr = Object.assign(
      new SyntaxError(
        'Unexpected token \'S\', "SecretBodyFragment999" is not valid JSON',
      ),
      {
        status: 400,
        type: 'entity.parse.failed',
        body: 'SecretBodyFragment999',
      },
    );

    const serialized = serializeError(parseErr);

    expect(serialized.message).toBe(MALFORMED_JSON_MESSAGE);
    expect(JSON.stringify(serialized)).not.toContain('SecretBodyFragment999');
  });
});
