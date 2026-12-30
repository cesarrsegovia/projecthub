import { IncomingMessage, type ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { format, inspect } from 'node:util';
import { Test } from '@nestjs/testing';
import { Logger, PinoLogger } from 'nestjs-pino';
import pg from 'pg';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfigModule } from '../config/index.js';
import {
  LoggingModule,
  MALFORMED_JSON_MESSAGE,
  isMalformedJsonBodyError,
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

async function createRealLoggerWithCapturedStdout() {
  const previousEnv = { ...process.env };
  process.env['NODE_ENV'] = 'test';
  process.env['PORT'] = '3000';
  process.env['LOG_LEVEL'] = 'info';
  process.env['DATABASE_URL'] =
    'postgresql://projecthub:projecthub@localhost:5433/projecthub';

  const lines: string[] = [];
  const stdoutSpy = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation((chunk: string | Uint8Array): boolean => {
      const text =
        typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
          lines.push(trimmed);
        }
      }
      return true;
    });

  const moduleRef = await Test.createTestingModule({
    imports: [AppConfigModule, LoggingModule],
  }).compile();

  return {
    logger: moduleRef.get(Logger),
    pinoLogger: await moduleRef.resolve(PinoLogger),
    lines,
    async cleanup() {
      await moduleRef.close();
      stdoutSpy.mockRestore();
      process.env = previousEnv;
    },
  };
}

describe('logging utilities and serializers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it('serializes request URL and referer header without query strings and omits req.query', () => {
    const { req } = createMockReqRes('req-url-1');
    req.id = 'req-url-1';
    req.headers['referer'] =
      'https://app.projecthub.local/invitations/accept?token=RefererSecretToken88&org=acme#confirm';

    const serialized = serializeRequest(req);

    expect(serialized.url).toBe('/projects');
    expect(serialized.headers.referer).toBe(
      'https://app.projecthub.local/invitations/accept',
    );
    expect('query' in serialized).toBe(false);
    const json = JSON.stringify(serialized);
    expect(json).not.toContain('secretToken');
    expect(json).not.toContain('abc123');
    expect(json).not.toContain('RefererSecretToken88');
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

  it('stops at a cycle of causes while looking for a malformed JSON error', () => {
    // The getter ends the chain on its own, so a missing guard fails instead of hanging.
    let reads = 0;
    const cyclic = new Error('cyclic');
    Object.defineProperty(cyclic, 'cause', {
      get: () => (++reads < 1000 ? cyclic : undefined),
    });

    expect(isMalformedJsonBodyError(cyclic)).toBe(false);
    expect(reads).toBe(1);
  });
});

const SECRET = 'persona@ejemplo.com';

function createPgError(code?: string): pg.DatabaseError {
  // The last message line imitates a stack frame.
  const error = new pg.DatabaseError(
    `invalid input syntax for type uuid: "${SECRET}"\nLINE 1: '${SECRET}'\n    at ${SECRET}`,
    120,
    'error',
  );
  error.code = code;
  error.detail = `Key (email)=(${SECRET}) already exists.`;
  error.constraint = 'UQ_users_email';
  error.table = 'users';
  error.column = 'email';
  return error;
}

const DATABASE_ERRORS: Array<[string, () => Error, string]> = [
  [
    'QueryFailedError',
    () =>
      new QueryFailedError(
        `SELECT * FROM "users" WHERE "email" = '${SECRET}'`,
        [SECRET],
        createPgError('22P02'),
      ),
    'Database error (22P02)',
  ],
  ['DatabaseError', () => createPgError('22P02'), 'Database error (22P02)'],
  [
    'EntityNotFoundError',
    () => new EntityNotFoundError('User', { email: SECRET }),
    'Entity not found',
  ],
];

describe('error logging through the real logger', () => {
  type Harness = Awaited<ReturnType<typeof createRealLoggerWithCapturedStdout>>;
  let harness: Harness;

  beforeEach(async () => {
    harness = await createRealLoggerWithCapturedStdout();
    harness.lines.length = 0;
  });

  afterEach(async () => {
    await harness.cleanup();
  });

  function readOnlyRecord(): Record<string, unknown> {
    expect(harness.lines).toHaveLength(1);
    return JSON.parse(harness.lines[0] ?? '') as Record<string, unknown>;
  }

  const LOG_FORMS: Array<[string, (h: Harness, error: Error) => void, string]> =
    [
      [
        'only argument',
        (h, e) => {
          h.logger.error(e);
        },
        'err',
      ],
      [
        'argument and context',
        (h, e) => {
          h.logger.error(e, 'Ctx');
        },
        'err',
      ],
      [
        'message and error',
        (h, e) => {
          h.logger.error('m', e);
        },
        'context',
      ],
      [
        'message, error and context',
        (h, e) => {
          h.logger.error('m', e, 'Ctx');
        },
        'err',
      ],
      [
        'fields, message, error and context',
        (h, e) => {
          h.logger.error({ id: 1 }, 'm', e, 'Ctx');
        },
        'err',
      ],
      [
        'PinoLogger message and error',
        (h, e) => {
          h.pinoLogger.error('m', e);
        },
        'err',
      ],
      [
        'format argument',
        (h, e) => {
          h.logger.error('m %s', e, 'Ctx');
        },
        'err',
      ],
      [
        'PinoLogger argument',
        (h, e) => {
          h.pinoLogger.error(e);
        },
        'err',
      ],
      [
        'err key',
        (h, e) => {
          h.logger.error({ err: e });
        },
        'err',
      ],
      [
        'other key',
        (h, e) => {
          h.logger.error({ failure: e });
        },
        'failure',
      ],
      [
        'nested',
        (h, e) => {
          h.logger.error({ a: { b: { e } } });
        },
        'a.b.e',
      ],
      [
        'array',
        (h, e) => {
          h.logger.error({ list: [e] });
        },
        'list.0',
      ],
      [
        'circular object',
        (h, e) => {
          const node: Record<string, unknown> = { e };
          node['self'] = node;
          h.logger.error({ node });
        },
        'node.e',
      ],
      [
        'cause',
        (h, e) => {
          h.logger.error(
            new Error('top', { cause: new Error('middle', { cause: e }) }),
          );
        },
        'err.cause.cause',
      ],
      [
        'AggregateError',
        (h, e) => {
          h.logger.error({ err: new AggregateError([e], 'batch') }, 'm');
        },
        'err.errors.0',
      ],
      [
        'child',
        (h, e) => {
          h.pinoLogger.logger.child({ failure: e }).info('m');
        },
        'failure',
      ],
      [
        'child err key',
        (h, e) => {
          h.pinoLogger.logger.child({ err: e }).info('m');
        },
        'err',
      ],
      [
        'assign',
        (h, e) => {
          h.pinoLogger.runInContext(() => {
            h.pinoLogger.assign({ failure: e });
            h.pinoLogger.info('m');
          });
        },
        'failure',
      ],
      [
        'runInContext',
        (h, e) => {
          h.pinoLogger.runInContext(
            () => {
              h.logger.log('m');
            },
            { bindings: { failure: e } },
          );
        },
        'failure',
      ],
    ];

  describe.each(DATABASE_ERRORS)('%s', (type, createError, safeMessage) => {
    it.each(LOG_FORMS)('is safe as %s', (_form, log, path) => {
      log(harness, createError());

      const record = readOnlyRecord();
      expect(harness.lines[0]).not.toContain(SECRET);
      expect(harness.lines[0]).not.toMatch(
        /"(query|parameters|driverError|detail|criteria)"/,
      );
      const logged = path
        .split('.')
        .reduce<unknown>(
          (value, key) => (value as Record<string, unknown>)[key],
          record,
        ) as Record<string, unknown>;
      expect(logged).toMatchObject({ type, message: safeMessage });
      expect(logged['stack']).toMatch(/^[^\n]+\n {4}at /);
      expect(String(logged['stack']).split('\n')[0]).toBe(
        `${type}: ${safeMessage}`,
      );
    });
  });

  it('derives msg from the safe message', () => {
    harness.logger.error(createPgError('22P02'));
    expect(readOnlyRecord()['msg']).toBe('Database error (22P02)');
  });

  it('keeps only the SQLSTATE code and schema names, and works without a code', () => {
    harness.logger.error({ err: createPgError('23505') });
    harness.logger.error({ err: createPgError() });

    const [withCode, withoutCode] = harness.lines.map(
      (line) => (JSON.parse(line) as { err: Record<string, unknown> }).err,
    );
    expect(withCode).toEqual({
      type: 'DatabaseError',
      message: 'Database error (23505)',
      stack: expect.any(String) as string,
      code: '23505',
      constraint: 'UQ_users_email',
      table: 'users',
      column: 'email',
    });
    expect(withoutCode?.['message']).toBe('Database error');
    expect(withoutCode).not.toHaveProperty('code');
  });

  it('keeps the output of objects that define toJSON', () => {
    const user = { password: SECRET, toJSON: () => ({ id: 7 }) };
    harness.logger.log({ user, nested: { user } });

    expect(readOnlyRecord()).toMatchObject({
      user: { id: 7 },
      nested: { user: { id: 7 } },
    });
    expect(harness.lines[0]).not.toContain(SECRET);
  });

  it.each([
    [
      'a nested field',
      (bad: object) => {
        harness.logger.error({ nested: bad }, 'still logged', 'Ctx');
      },
    ],
    [
      'the root',
      (bad: object) => {
        harness.pinoLogger.error(bad, 'still logged');
      },
    ],
    [
      'a redacted key',
      (bad: object) => {
        harness.logger.error({ headers: bad }, 'still logged', 'Ctx');
      },
    ],
  ])('does not throw when a getter throws in %s', (_place, log) => {
    const bad = Object.defineProperty({}, 'value', {
      enumerable: true,
      get() {
        throw new Error('getter failure');
      },
    });

    expect(() => {
      log(bad);
    }).not.toThrow();
    expect(readOnlyRecord()['msg']).toBe('still logged');
  });

  it('keeps the rest of an error whose getter throws', () => {
    const error = new Error('readable message');
    Object.defineProperty(error, 'code', {
      get() {
        throw new Error('getter failure');
      },
    });
    harness.logger.error(error);
    expect(readOnlyRecord()).toMatchObject({
      err: { message: 'readable message' },
    });
  });

  it('truncates a chain of 20,000 causes', () => {
    let error = new Error('root');
    for (let i = 1; i < 20_000; i++) {
      error = new Error(`level ${i}`, { cause: error });
    }
    harness.logger.error(error);

    const record = readOnlyRecord();
    expect(record['msg']).toBe('level 19999');
    expect(harness.lines[0]).toContain('"message":"level 19990"');
    expect(harness.lines[0]).toContain('"message":"[Truncated]"');
    expect(harness.lines[0]).not.toContain('"message":"level 19989"');
  });

  it('marks cycles between causes and aggregated errors', () => {
    const outer = new AggregateError([], 'outer');
    const inner = new Error('inner', { cause: outer });
    outer.errors.push(inner);
    harness.logger.error(outer);

    expect(readOnlyRecord()).toMatchObject({
      err: {
        message: 'outer',
        errors: [{ message: 'inner', cause: { type: 'CircularError' } }],
      },
    });
  });

  it('logs primitive causes', () => {
    harness.logger.error(new Error('text', { cause: 'plain reason' }));
    harness.logger.error(new Error('number', { cause: 42 }));

    expect(harness.lines[0]).toContain('"message":"plain reason"');
    expect(harness.lines[1]).toContain('"message":"42"');
  });

  it.each([
    ['a SQLSTATE-like code', { code: '40001' }],
    ['a severity', { severity: 'ERROR' }],
    ['a network code', { code: 'ECONNREFUSED' }],
    ['a database error name', { name: 'QueryFailedError' }],
  ])('keeps the message of an unrelated error with %s', (_case, extra) => {
    const error = Object.assign(new Error('useful message'), extra);
    harness.logger.error({ failure: error }, 'm');

    const failure = readOnlyRecord()['failure'] as Record<string, unknown>;
    expect(failure['message']).toBe('useful message');
    expect(failure['stack']).toContain('useful message');
  });

  it('does not modify the logged object or its errors', () => {
    const error = createPgError('22P02');
    const { message, stack } = error;
    const fields = Object.freeze({ failure: error, nested: { error } });
    // PinoLogger hands the caller's object straight to Pino.
    harness.pinoLogger.error(fields, 'm');

    expect(readOnlyRecord()['failure']).toMatchObject({
      message: 'Database error (22P02)',
    });
    expect(fields.failure).toBe(error);
    expect(fields.nested.error).toBe(error);
    expect(error.message).toBe(message);
    expect(error.stack).toBe(stack);
    expect(error.detail).toContain(SECRET);
  });

  it.each([
    [
      'an argument',
      (bad: object, e: Error) => {
        harness.logger.error({ headers: bad }, 'm', e, 'Ctx');
      },
    ],
    [
      'the err key',
      (bad: object, e: Error) => {
        harness.logger.error({ headers: bad, err: e }, 'm', 'Ctx');
      },
    ],
    [
      'an argument after unreadable fields',
      (bad: object, e: Error) => {
        harness.pinoLogger.error(bad, 'm', e);
      },
    ],
  ])(
    'keeps the sanitized error given as %s when the call cannot be serialized',
    (_place, log) => {
      const bad = Object.defineProperty({}, 'authorization', {
        enumerable: true,
        configurable: true,
        get() {
          throw new Error('getter failure');
        },
      });

      log(bad, createPgError('22P02'));

      expect(readOnlyRecord()).toMatchObject({
        logFailure: 'Log fields could not be serialized',
        msg: 'm',
        err: { type: 'DatabaseError', message: 'Database error (22P02)' },
      });
      expect(harness.lines[0]).not.toContain(SECRET);
    },
  );

  it('does not throw when the error of a failed call cannot be serialized either', () => {
    // A function without a prototype cannot be converted to a string.
    const hostile = Object.setPrototypeOf(() => 1, null) as unknown;

    expect(() => {
      harness.pinoLogger.error({ err: hostile }, 'm');
    }).not.toThrow();
    expect(readOnlyRecord()).toMatchObject({
      logFailure: 'Log fields could not be serialized',
      msg: 'm',
    });
  });

  it.each([
    'timeout expired',
    'timeout exceeded when trying to connect',
    'Connection terminated',
    'Connection terminated unexpectedly',
    'Connection terminated due to connection timeout',
    'Query read timeout',
    'Client has encountered a connection error and is not queryable',
    'Client was closed and is not queryable',
    'Cannot use a pool after calling end on the pool',
  ])('keeps the fixed database client message "%s"', (text) => {
    harness.logger.error(
      new QueryFailedError('SELECT $1', [SECRET], new Error(text)),
    );

    const record = readOnlyRecord();
    expect(record).toMatchObject({ msg: text, err: { message: text } });
    expect(harness.lines[0]).toContain(`"stack":"QueryFailedError: ${text}\\n`);
    expect(harness.lines[0]).not.toContain(SECRET);
  });

  it.each([
    `Connection terminated: ${SECRET}`,
    `${SECRET} timeout expired`,
    'connection terminated',
  ])('hides the database client message "%s"', (text) => {
    harness.logger.error(new QueryFailedError('SELECT 1', [], new Error(text)));

    expect(readOnlyRecord()).toMatchObject({
      err: { message: 'Database error' },
    });
    expect(harness.lines[0]).not.toContain(text);
  });

  it('keeps the err field when another error follows the message', () => {
    harness.logger.error(
      { err: new Error('first') },
      'm',
      new Error('second'),
      'Ctx',
    );

    expect(readOnlyRecord()).toMatchObject({ err: { message: 'first' } });
  });

  it('does not expose the headers of a logged request that carries an error', () => {
    const { req } = createMockReqRes();
    req.headers = { authorization: SECRET };
    req.rawHeaders = ['Authorization', SECRET];
    harness.pinoLogger.error(Object.assign(req, { err: new Error('x') }), 'm');

    expect(readOnlyRecord()['msg']).toBe('m');
    expect(harness.lines[0]).not.toContain(SECRET);
  });
});

describe('database errors printed outside the logger', () => {
  const WRAPPERS: Array<[string, (error: Error) => unknown]> = [
    ['alone', (e) => e],
    ['nested in an object', (e) => ({ a: { b: e } })],
    ['as the cause of another error', (e) => new Error('outer', { cause: e })],
    ['inside an AggregateError', (e) => new AggregateError([e], 'batch')],
  ];

  describe.each(DATABASE_ERRORS)('%s', (type, createError, safeMessage) => {
    it.each(WRAPPERS)('is safe and readable %s', (_case, wrap) => {
      const value = wrap(createError());

      // `console.log` goes through `format`, Nest's console through `inspect`.
      for (const output of [inspect(value, { depth: 5 }), format(value)]) {
        expect(output).not.toContain(SECRET);
        expect(output).not.toMatch(/query:|parameters|driverError|criteria/);
        expect(output).toMatch(
          new RegExp(
            `${type}: ${safeMessage.replace(/[()]/g, '\\$&')}\\n +at `,
          ),
        );
      }
    });
  });

  it('shows the SQLSTATE code and schema names', () => {
    const output = inspect(createPgError('23505'));

    expect(output).toContain("code: '23505'");
    expect(output).toContain("constraint: 'UQ_users_email'");
    expect(output).toContain("table: 'users'");
    expect(output).toContain("column: 'email'");
  });
});
