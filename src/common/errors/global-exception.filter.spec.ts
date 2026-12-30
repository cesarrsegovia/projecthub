import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsEmail, IsInt, Min } from 'class-validator';
import { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { MALFORMED_JSON_MESSAGE } from '../logging/index.js';
import {
  GlobalExceptionFilter,
  ValidationException,
  createValidationPipe,
} from './index.js';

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
    expect(reads).toBe(1);
  });
});
