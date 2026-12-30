import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsEmail, IsInt, Min } from 'class-validator';
import { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { captureStdout } from '../../../test/support/capture-stdout.js';
import { AppConfigModule } from '../config/index.js';
import { LoggingModule, MALFORMED_JSON_MESSAGE } from '../logging/index.js';
import { GlobalExceptionFilter, createValidationPipe } from './index.js';
import { ValidationException } from './validation.exception.js';

class SampleCreateDto {
  @IsEmail()
  email!: string;

  @IsInt()
  @Min(1)
  capacity!: number;
}

interface MockHttpContext {
  host: ArgumentsHost;
  getStatus: () => number | undefined;
  getBody: () => unknown;
  getHeaders: () => Record<string, string>;
}

function createMockHttpHost(
  incomingHeaders: Record<string, string> = {},
): MockHttpContext {
  let statusCode: number | undefined;
  let jsonBody: unknown;
  const responseHeaders: Record<string, string> = {};

  const req = {
    method: 'POST',
    url: '/sample',
    headers: incomingHeaders,
    id: undefined as string | undefined,
  };

  const res = {
    headersSent: false,
    getHeader(name: string): string | undefined {
      return responseHeaders[name.toLowerCase()];
    },
    setHeader(name: string, value: string): void {
      responseHeaders[name.toLowerCase()] = value;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return this;
    },
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
      getNext: () => undefined,
    }),
  } as unknown as ArgumentsHost;

  return {
    host,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeaders: () => responseHeaders,
  };
}

describe('GlobalExceptionFilter', () => {
  async function createFilterWithMockLogger() {
    const loggerMock = {
      error: vi.fn(),
      warn: vi.fn(),
      log: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
      fatal: vi.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        GlobalExceptionFilter,
        {
          provide: Logger,
          useValue: loggerMock,
        },
      ],
    }).compile();

    return {
      filter: moduleRef.get(GlobalExceptionFilter),
      loggerMock,
    };
  }

  it('formats standard HTTP exceptions uniformly with requestId', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-404-check' });

    filter.catch(new NotFoundException('Project not found'), ctx.host);

    expect(ctx.getStatus()).toBe(404);
    expect(ctx.getHeaders()['x-request-id']).toBe('req-404-check');
    expect(ctx.getBody()).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Project not found',
      requestId: 'req-404-check',
    });
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('preserves explicit custom code on 4xx HttpException', async () => {
    const { filter } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-409' });

    filter.catch(
      new ConflictException({
        code: 'PROJECT_ARCHIVED',
        message: 'Archived project is read-only',
      }),
      ctx.host,
    );

    expect(ctx.getStatus()).toBe(409);
    expect(ctx.getBody()).toEqual({
      statusCode: 409,
      code: 'PROJECT_ARCHIVED',
      message: 'Archived project is read-only',
      requestId: 'req-409',
    });
  });

  it('formats validation errors detailing every invalid and unknown field', async () => {
    const { filter } = await createFilterWithMockLogger();
    const pipe = createValidationPipe();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-val-1' });

    let caught: unknown;
    try {
      await pipe.transform(
        {
          email: 'not-an-email',
          capacity: 0,
          unexpectedField: 'nope',
        },
        { type: 'body', metatype: SampleCreateDto },
      );
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ValidationException);
    filter.catch(caught, ctx.host);

    expect(ctx.getStatus()).toBe(400);
    const body = ctx.getBody() as {
      statusCode: number;
      code: string;
      message: string;
      requestId: string;
      details: Array<{ field: string; constraints: string[] }>;
    };

    expect(body.statusCode).toBe(400);
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.message).toBe('Validation failed');
    expect(body.requestId).toBe('req-val-1');

    const fields = body.details.map((item) => item.field);
    expect(fields).toContain('unexpectedField');
    expect(fields).toContain('email');
    expect(fields).toContain('capacity');
  });

  it('responds 500 generic for unexpected errors, logs stack, and never leaks details', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-500-secret' });

    const dbError = new Error(
      'connection to postgres://projecthub:TopSecret@localhost:5433 failed',
    );

    filter.catch(dbError, ctx.host);

    expect(ctx.getStatus()).toBe(500);
    const responseBody = ctx.getBody();
    expect(responseBody).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: 'req-500-secret',
    });
    expect(JSON.stringify(responseBody)).not.toContain('TopSecret');
    expect(JSON.stringify(responseBody)).not.toContain('stack');

    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    const [loggedPayload, loggedMessage, loggedContext] = loggerMock.error.mock
      .calls[0] as [{ err: Error; requestId: string }, string, string];
    expect(loggedPayload.requestId).toBe('req-500-secret');
    expect(loggedPayload.err).toBe(dbError);
    expect(loggedPayload.err.stack).toContain('Error:');
    expect(loggedMessage).toBe('Unhandled exception');
    expect(loggedContext).toBe('GlobalExceptionFilter');
  });

  it('does not leak internal details when InternalServerErrorException is thrown', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-http-500' });

    filter.catch(
      new InternalServerErrorException('Sensitive SQL constraint failure'),
      ctx.host,
    );

    expect(ctx.getStatus()).toBe(500);
    expect(ctx.getBody()).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: 'req-http-500',
    });
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
  });

  it('returns fixed 400 message without body fragments when JSON parsing fails', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-bad-json' });

    const syntaxError = Object.assign(
      new SyntaxError(
        'Unexpected token \'P\', "PrivateBodySnippet123" is not valid JSON',
      ),
      {
        status: 400,
        type: 'entity.parse.failed',
        body: 'PrivateBodySnippet123',
      },
    );
    const mappedException = new BadRequestException(syntaxError.message, {
      cause: syntaxError,
    });

    filter.catch(mappedException, ctx.host);

    expect(ctx.getStatus()).toBe(400);
    expect(ctx.getBody()).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: MALFORMED_JSON_MESSAGE,
      requestId: 'req-bad-json',
    });
    expect(JSON.stringify(ctx.getBody())).not.toContain(
      'PrivateBodySnippet123',
    );
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('returns fixed 400 message for non-SyntaxError body parser errors marked with entity.parse.failed', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({
      'x-request-id': 'req-entity-parse-failed',
    });
    const bodySentinel = 'PrivateEntityParseSnippet456';
    const parseError = Object.assign(
      new Error(`Unexpected payload "${bodySentinel}"`),
      {
        type: 'entity.parse.failed',
      },
    );

    expect(parseError).not.toBeInstanceOf(SyntaxError);

    filter.catch(parseError, ctx.host);

    expect(ctx.getStatus()).toBe(400);
    expect(ctx.getBody()).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: MALFORMED_JSON_MESSAGE,
      requestId: 'req-entity-parse-failed',
    });
    expect(JSON.stringify(ctx.getBody())).not.toContain(bodySentinel);
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('strips query strings from route-not-found 404 messages while keeping domain 404 messages intact', async () => {
    const { filter } = await createFilterWithMockLogger();

    const routeCtx = createMockHttpHost({ 'x-request-id': 'req-404-qs' });
    filter.catch(
      new NotFoundException(
        'Cannot GET /missing/resource?token=SecretQueryToken99&page=2',
      ),
      routeCtx.host,
    );

    expect(routeCtx.getStatus()).toBe(404);
    expect(routeCtx.getBody()).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Cannot GET /missing/resource',
      requestId: 'req-404-qs',
    });
    expect(JSON.stringify(routeCtx.getBody())).not.toContain(
      'SecretQueryToken99',
    );

    const domainCtx = createMockHttpHost({ 'x-request-id': 'req-404-domain' });
    filter.catch(
      new NotFoundException('Cannot DELETE archived project'),
      domainCtx.host,
    );
    expect(domainCtx.getBody()).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Cannot DELETE archived project',
      requestId: 'req-404-domain',
    });
  });

  it('does not overflow and preserves the original error when error causes form a cycle', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-cycle-500' });

    const originalError = new Error('Original unexpected cyclic failure');
    // The getter ends the chain on its own, so a missing guard fails instead of hanging.
    let reads = 0;
    Object.defineProperty(originalError, 'cause', {
      get: () => (++reads < 1000 ? originalError : undefined),
    });

    filter.catch(originalError, ctx.host);

    expect(ctx.getStatus()).toBe(500);
    expect(ctx.getBody()).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: 'req-cycle-500',
    });
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    const [loggedPayload] = loggerMock.error.mock.calls[0] as [
      { err: Error; requestId: string },
    ];
    expect(loggedPayload.err).toBe(originalError);
    expect(loggedPayload.requestId).toBe('req-cycle-500');
    expect(reads).toBe(0);

    let badRequestReads = 0;
    const cyclicBadRequest = new BadRequestException('Cyclic 400 error');
    Object.defineProperty(cyclicBadRequest, 'cause', {
      get: () => (++badRequestReads < 1000 ? cyclicBadRequest : undefined),
    });

    const badRequestCtx = createMockHttpHost({
      'x-request-id': 'req-cycle-400',
    });
    filter.catch(cyclicBadRequest, badRequestCtx.host);

    expect(badRequestCtx.getStatus()).toBe(400);
    expect(badRequestCtx.getBody()).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: 'Cyclic 400 error',
      requestId: 'req-cycle-400',
    });
    expect(badRequestReads).toBe(1);
  });

  it.each([
    {
      statusCode: HttpStatus.BAD_GATEWAY,
      defaultCode: 'BAD_GATEWAY',
      explicitCode: 'UPSTREAM_BAD_GATEWAY',
      expectedMessage: 'Bad gateway',
    },
    {
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      defaultCode: 'SERVICE_UNAVAILABLE',
      explicitCode: 'DB_UNAVAILABLE',
      expectedMessage: 'Service unavailable',
    },
    {
      statusCode: HttpStatus.GATEWAY_TIMEOUT,
      defaultCode: 'GATEWAY_TIMEOUT',
      explicitCode: 'UPSTREAM_TIMEOUT',
      expectedMessage: 'Gateway timeout',
    },
    {
      statusCode: HttpStatus.NOT_IMPLEMENTED,
      defaultCode: 'NOT_IMPLEMENTED',
      explicitCode: 'FEATURE_UNSUPPORTED',
      expectedMessage: 'Server error',
    },
  ])(
    'hides sentinel messages in response and log text for $statusCode HttpException while preserving code',
    async ({ statusCode, defaultCode, explicitCode, expectedMessage }) => {
      const sentinel = `SentinelInternalDetail_${statusCode}_Secret99`;

      const { filter: stringFilter, loggerMock: stringLogger } =
        await createFilterWithMockLogger();
      const stringCtx = createMockHttpHost({
        'x-request-id': `req-${statusCode}-str`,
      });
      const stringException = new HttpException(sentinel, statusCode);

      stringFilter.catch(stringException, stringCtx.host);

      expect(stringCtx.getStatus()).toBe(statusCode);
      expect(stringCtx.getBody()).toEqual({
        statusCode,
        code: defaultCode,
        message: expectedMessage,
        requestId: `req-${statusCode}-str`,
      });
      expect(JSON.stringify(stringCtx.getBody())).not.toContain(sentinel);

      expect(stringLogger.error).toHaveBeenCalledTimes(1);
      const [strLogPayload, strLogMessage, strLogContext] = stringLogger.error
        .mock.calls[0] as [
        { err: HttpException; requestId: string },
        string,
        string,
      ];
      expect(strLogPayload.err).toBe(stringException);
      expect(strLogPayload.requestId).toBe(`req-${statusCode}-str`);
      expect(strLogMessage).toBe('Internal HTTP exception');
      expect(strLogMessage).not.toContain(sentinel);
      expect(strLogContext).toBe('GlobalExceptionFilter');

      const { filter: objectFilter, loggerMock: objectLogger } =
        await createFilterWithMockLogger();
      const objectCtx = createMockHttpHost({
        'x-request-id': `req-${statusCode}-obj`,
      });
      const objectException = new HttpException(
        { code: explicitCode, message: sentinel },
        statusCode,
      );

      objectFilter.catch(objectException, objectCtx.host);

      expect(objectCtx.getStatus()).toBe(statusCode);
      expect(objectCtx.getBody()).toEqual({
        statusCode,
        code: explicitCode,
        message: expectedMessage,
        requestId: `req-${statusCode}-obj`,
      });
      expect(JSON.stringify(objectCtx.getBody())).not.toContain(sentinel);

      expect(objectLogger.error).toHaveBeenCalledTimes(1);
      const [objLogPayload, objLogMessage, objLogContext] = objectLogger.error
        .mock.calls[0] as [
        { err: HttpException; requestId: string },
        string,
        string,
      ];
      expect(objLogPayload.err).toBe(objectException);
      expect(objLogPayload.requestId).toBe(`req-${statusCode}-obj`);
      expect(objLogMessage).toBe('Internal HTTP exception');
      expect(objLogMessage).not.toContain(sentinel);
      expect(objLogContext).toBe('GlobalExceptionFilter');
    },
  );

  it('preserves explicit code and hides sentinel message on 500 HttpException', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-500-explicit' });
    const sentinel = 'SentinelInternalDetail_500_Secret99';
    const exception = new InternalServerErrorException({
      code: 'CUSTOM_INTERNAL_CODE',
      message: sentinel,
    });

    filter.catch(exception, ctx.host);

    expect(ctx.getStatus()).toBe(500);
    expect(ctx.getBody()).toEqual({
      statusCode: 500,
      code: 'CUSTOM_INTERNAL_CODE',
      message: 'Internal server error',
      requestId: 'req-500-explicit',
    });
    expect(JSON.stringify(ctx.getBody())).not.toContain(sentinel);

    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    const [loggedPayload, loggedMessage, loggedContext] = loggerMock.error.mock
      .calls[0] as [{ err: HttpException; requestId: string }, string, string];
    expect(loggedPayload.err).toBe(exception);
    expect(loggedPayload.requestId).toBe('req-500-explicit');
    expect(loggedMessage).toBe('Internal HTTP exception');
    expect(loggedMessage).not.toContain(sentinel);
    expect(loggedContext).toBe('GlobalExceptionFilter');
  });

  it('keeps returning custom messages for 4xx HttpExceptions without logging errors', async () => {
    const { filter, loggerMock } = await createFilterWithMockLogger();
    const ctx = createMockHttpHost({ 'x-request-id': 'req-400-custom' });

    filter.catch(
      new BadRequestException('Invalid billing period range'),
      ctx.host,
    );

    expect(ctx.getStatus()).toBe(400);
    expect(ctx.getBody()).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: 'Invalid billing period range',
      requestId: 'req-400-custom',
    });
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  describe('with real LoggingModule serialization', () => {
    async function createFilterWithRealLogger() {
      const previousEnv = { ...process.env };
      process.env['NODE_ENV'] = 'test';
      process.env['PORT'] = '3000';
      process.env['LOG_LEVEL'] = 'info';
      process.env['DATABASE_URL'] =
        'postgresql://projecthub:projecthub@localhost:5433/projecthub';

      const stdout = captureStdout();
      const moduleRef = await Test.createTestingModule({
        imports: [AppConfigModule, LoggingModule],
        providers: [GlobalExceptionFilter],
      }).compile();
      stdout.lines.length = 0;

      return {
        filter: moduleRef.get(GlobalExceptionFilter),
        logger: moduleRef.get(Logger),
        stdout,
        async cleanup() {
          await moduleRef.close();
          stdout.restore();
          process.env = previousEnv;
        },
      };
    }

    it('responds 500 with fixed message and logs an error line when InternalServerErrorException is caused by a 400 SyntaxError', async () => {
      const harness = await createFilterWithRealLogger();
      try {
        const ctx = createMockHttpHost({
          'x-request-id': 'req-500-json-cause',
        });
        const exception = new InternalServerErrorException('x', {
          cause: Object.assign(new SyntaxError('y'), { status: 400 }),
        });

        harness.filter.catch(exception, ctx.host);

        expect(ctx.getStatus()).toBe(500);
        expect(ctx.getBody()).toEqual({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error',
          requestId: 'req-500-json-cause',
        });

        expect(harness.stdout.lines).toHaveLength(1);
        const record = harness.stdout.records()[0];
        expect(record).toMatchObject({
          level: 50,
          requestId: 'req-500-json-cause',
          msg: 'Internal HTTP exception',
          context: 'GlobalExceptionFilter',
          err: {
            type: 'InternalServerErrorException',
            message: 'x',
            cause: {
              type: 'SyntaxError',
              message: MALFORMED_JSON_MESSAGE,
              stack: `SyntaxError: ${MALFORMED_JSON_MESSAGE}`,
            },
          },
        });
      } finally {
        await harness.cleanup();
      }
    });

    it.each([
      {
        label: 'InternalServerErrorException (500)',
        outerType: 'InternalServerErrorException',
        outerMessage: 'Upstream payload processing failed',
        createOuter: (message: string, cause: Error) =>
          new InternalServerErrorException(message, { cause }),
        expectedStatus: 500,
        expectedCode: 'INTERNAL_SERVER_ERROR',
        expectedResponseMessage: 'Internal server error',
        expectedLogMessage: 'Internal HTTP exception',
      },
      {
        label: 'plain Error (500)',
        outerType: 'Error',
        outerMessage: 'Background parser crashed',
        createOuter: (message: string, cause: Error) =>
          new Error(message, { cause }),
        expectedStatus: 500,
        expectedCode: 'INTERNAL_SERVER_ERROR',
        expectedResponseMessage: 'Internal server error',
        expectedLogMessage: 'Unhandled exception',
      },
      {
        label: 'ServiceUnavailableException (503)',
        outerType: 'ServiceUnavailableException',
        outerMessage: 'Partner gateway returned unreadable JSON',
        createOuter: (message: string, cause: Error) =>
          new ServiceUnavailableException(message, { cause }),
        expectedStatus: 503,
        expectedCode: 'SERVICE_UNAVAILABLE',
        expectedResponseMessage: 'Service unavailable',
        expectedLogMessage: 'Internal HTTP exception',
      },
    ])(
      'preserves status, fixed response and outer error in log while sanitizing malformed JSON cause at level 1 and level 2 for $label',
      async ({
        outerType,
        outerMessage,
        createOuter,
        expectedStatus,
        expectedCode,
        expectedResponseMessage,
        expectedLogMessage,
      }) => {
        const bodySentinel = 'BodySentinel_PrivatePayload_9941';

        for (const depth of [1, 2] as const) {
          const harness = await createFilterWithRealLogger();
          try {
            const malformedJsonCause = Object.assign(
              new SyntaxError(
                `Unexpected token 'B', "${bodySentinel}" is not valid JSON`,
              ),
              {
                status: 400,
                type: 'entity.parse.failed',
                body: bodySentinel,
              },
            );
            const cause =
              depth === 1
                ? malformedJsonCause
                : new Error('Intermediate adapter failure', {
                    cause: malformedJsonCause,
                  });
            const exception = createOuter(outerMessage, cause);
            const requestId = `req-${outerType}-depth-${depth}`;
            const ctx = createMockHttpHost({ 'x-request-id': requestId });

            harness.filter.catch(exception, ctx.host);

            expect(ctx.getStatus()).toBe(expectedStatus);
            expect(ctx.getBody()).toEqual({
              statusCode: expectedStatus,
              code: expectedCode,
              message: expectedResponseMessage,
              requestId,
            });
            expect(JSON.stringify(ctx.getBody())).not.toContain(bodySentinel);
            expect(JSON.stringify(ctx.getBody())).not.toContain(outerMessage);

            expect(harness.stdout.lines).toHaveLength(1);
            const rawLine = harness.stdout.lines[0] ?? '';
            expect(rawLine).not.toContain(bodySentinel);

            const record = harness.stdout.records()[0] as {
              level: number;
              requestId: string;
              msg: string;
              context: string;
              err: {
                type: string;
                message: string;
                stack?: string;
                cause?: {
                  type: string;
                  message: string;
                  stack?: string;
                  cause?: {
                    type: string;
                    message: string;
                    stack?: string;
                  };
                };
              };
            };

            expect(record.level).toBe(50);
            expect(record.requestId).toBe(requestId);
            expect(record.msg).toBe(expectedLogMessage);
            expect(record.context).toBe('GlobalExceptionFilter');
            expect(record.err.type).toBe(outerType);
            expect(record.err.message).toBe(outerMessage);
            expect(record.err.stack).toContain(`${outerType}: ${outerMessage}`);

            if (depth === 1) {
              expect(record.err.cause).toEqual({
                type: 'SyntaxError',
                message: MALFORMED_JSON_MESSAGE,
                stack: `SyntaxError: ${MALFORMED_JSON_MESSAGE}`,
              });
            } else {
              expect(record.err.cause?.type).toBe('Error');
              expect(record.err.cause?.message).toBe(
                'Intermediate adapter failure',
              );
              expect(record.err.cause?.cause).toEqual({
                type: 'SyntaxError',
                message: MALFORMED_JSON_MESSAGE,
                stack: `SyntaxError: ${MALFORMED_JSON_MESSAGE}`,
              });
            }
          } finally {
            await harness.cleanup();
          }
        }
      },
    );

    it('keeps responding 400 without error log and sanitizing the whole Nest 400 wrapper when logged', async () => {
      const harness = await createFilterWithRealLogger();
      try {
        const bodySentinel = 'BodySentinel_ClientInvalidJson_7712';
        const syntaxError = Object.assign(
          new SyntaxError(
            `Unexpected token 'B', "${bodySentinel}" is not valid JSON`,
          ),
          {
            status: 400,
            type: 'entity.parse.failed',
            body: bodySentinel,
          },
        );
        const nestWrapper = new BadRequestException(syntaxError.message, {
          cause: syntaxError,
        });

        const ctx = createMockHttpHost({ 'x-request-id': 'req-nest-400-wrap' });
        harness.filter.catch(nestWrapper, ctx.host);

        expect(ctx.getStatus()).toBe(400);
        expect(ctx.getBody()).toEqual({
          statusCode: 400,
          code: 'BAD_REQUEST',
          message: MALFORMED_JSON_MESSAGE,
          requestId: 'req-nest-400-wrap',
        });
        expect(JSON.stringify(ctx.getBody())).not.toContain(bodySentinel);
        expect(harness.stdout.lines).toHaveLength(0);

        harness.logger.error(nestWrapper);
        expect(harness.stdout.lines).toHaveLength(1);
        expect(harness.stdout.lines[0]).not.toContain(bodySentinel);
        expect(harness.stdout.records()[0]).toMatchObject({
          level: 50,
          msg: MALFORMED_JSON_MESSAGE,
          err: {
            type: 'BadRequestException',
            message: MALFORMED_JSON_MESSAGE,
            stack: `BadRequestException: ${MALFORMED_JSON_MESSAGE}`,
          },
        });
        const loggedErr = (
          harness.stdout.records()[0] as { err: Record<string, unknown> }
        ).err;
        expect('cause' in loggedErr).toBe(false);
      } finally {
        await harness.cleanup();
      }
    });

    it('responds 500 and logs an error line when a server JSON.parse SyntaxError is thrown directly', async () => {
      const harness = await createFilterWithRealLogger();
      try {
        const ctx = createMockHttpHost({
          'x-request-id': 'req-500-server-json-parse',
        });
        let parseError: SyntaxError | undefined;
        try {
          JSON.parse('{invalid');
        } catch (error: unknown) {
          if (error instanceof SyntaxError) {
            parseError = error;
          }
        }

        if (!(parseError instanceof SyntaxError)) {
          throw new Error('Expected JSON.parse to throw a SyntaxError');
        }

        harness.filter.catch(parseError, ctx.host);

        expect(ctx.getStatus()).toBe(500);
        expect(ctx.getBody()).toEqual({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error',
          requestId: 'req-500-server-json-parse',
        });

        expect(harness.stdout.lines).toHaveLength(1);
        expect(harness.stdout.records()[0]).toMatchObject({
          level: 50,
          requestId: 'req-500-server-json-parse',
          msg: 'Unhandled exception',
          context: 'GlobalExceptionFilter',
          err: {
            type: 'SyntaxError',
            message: parseError.message,
          },
        });
      } finally {
        await harness.cleanup();
      }
    });
  });
});
