import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import {
  BadRequestException,
  HttpException,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  MALFORMED_JSON_MESSAGE,
  isMalformedJsonBodyError,
  serializeError,
  serializeRequest,
} from './serializers.js';

describe('serializers', () => {
  it('serializes request URL and referer header without query strings and omits req.query', () => {
    const req = Object.assign(new IncomingMessage(new Socket()), {
      id: 'req-url-1',
      method: 'GET',
      url: '/projects?secretToken=abc123&page=2',
      originalUrl: '/projects?secretToken=abc123&page=2',
      query: { secretToken: 'abc123', page: '2' },
      headers: {
        'x-request-id': 'req-url-1',
        referer:
          'https://app.projecthub.local/invitations/accept?token=RefererSecretToken88&org=acme#confirm',
      },
    });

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

  it('strips URL fragments when there is no query string from request URL and referer', () => {
    const req = Object.assign(new IncomingMessage(new Socket()), {
      id: 'req-fragment-only',
      method: 'GET',
      url: '/projects/active#UrlFragmentSecret44',
      originalUrl: '/projects/active#UrlFragmentSecret44',
      headers: {
        'x-request-id': 'req-fragment-only',
        referer:
          'https://app.projecthub.local/invitations/accept#RefererFragmentSecret55',
      },
    });

    const serialized = serializeRequest(req);

    expect(serialized.url).toBe('/projects/active');
    expect(serialized.headers.referer).toBe(
      'https://app.projecthub.local/invitations/accept',
    );
    const json = JSON.stringify(serialized);
    expect(json).not.toContain('UrlFragmentSecret44');
    expect(json).not.toContain('RefererFragmentSecret55');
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

  it('treats Nest 400 HttpException wrappers of malformed JSON as malformed JSON and sanitizes them completely', () => {
    const bodySentinel = 'SecretWrappedBodyFragment555';
    const parseErr = Object.assign(
      new SyntaxError(
        `Unexpected token 'S', "${bodySentinel}" is not valid JSON`,
      ),
      {
        status: 400,
        type: 'entity.parse.failed',
        body: bodySentinel,
      },
    );
    const nestWrapper = new BadRequestException(parseErr.message, {
      cause: parseErr,
    });

    expect(isMalformedJsonBodyError(nestWrapper)).toBe(true);
    const serialized = serializeError(nestWrapper);
    expect(serialized).toEqual({
      type: 'BadRequestException',
      message: MALFORMED_JSON_MESSAGE,
      stack: `BadRequestException: ${MALFORMED_JSON_MESSAGE}`,
    });
    expect(JSON.stringify(serialized)).not.toContain(bodySentinel);
  });

  it('recognizes a malformed JSON cause nested below an intermediate error inside a BadRequestException', () => {
    const bodySentinel = 'SecretDeepWrappedBodyFragment777';
    const parseErr = Object.assign(
      new SyntaxError(
        `Unexpected token 'S', "${bodySentinel}" is not valid JSON`,
      ),
      {
        status: 400,
        type: 'entity.parse.failed',
        body: bodySentinel,
      },
    );
    const intermediate = new Error('Intermediate JSON wrapper', {
      cause: parseErr,
    });
    const nestWrapper = new BadRequestException(
      `Invalid JSON payload: "${bodySentinel}"`,
      { cause: intermediate },
    );

    expect(isMalformedJsonBodyError(nestWrapper)).toBe(true);
    const serialized = serializeError(nestWrapper);
    expect(serialized).toEqual({
      type: 'BadRequestException',
      message: MALFORMED_JSON_MESSAGE,
      stack: `BadRequestException: ${MALFORMED_JSON_MESSAGE}`,
    });
    expect(JSON.stringify(serialized)).not.toContain(bodySentinel);
  });

  it.each([
    {
      label: 'InternalServerErrorException',
      expectedType: 'InternalServerErrorException',
      outerMessage: 'Internal JSON processing failure',
      createOuter: (message: string, cause: Error) =>
        new InternalServerErrorException(message, { cause }),
    },
    {
      label: 'Error',
      expectedType: 'Error',
      outerMessage: 'Unexpected worker failure',
      createOuter: (message: string, cause: Error) =>
        new Error(message, { cause }),
    },
    {
      label: 'ServiceUnavailableException',
      expectedType: 'ServiceUnavailableException',
      outerMessage: 'Upstream dependency failure',
      createOuter: (message: string, cause: Error) =>
        new ServiceUnavailableException(message, { cause }),
    },
  ])(
    'keeps outer $label fields and replaces only the malformed JSON cause at level 1 and level 2',
    ({ expectedType, outerMessage, createOuter }) => {
      const bodySentinel = 'SentinelMalformedBody_3319';
      const parseErr = Object.assign(
        new SyntaxError(
          `Unexpected token 'S', "${bodySentinel}" is not valid JSON`,
        ),
        {
          status: 400,
          type: 'entity.parse.failed',
          body: bodySentinel,
        },
      );

      const level1 = createOuter(outerMessage, parseErr);
      expect(isMalformedJsonBodyError(level1)).toBe(false);
      const serializedLevel1 = serializeError(level1);
      expect(serializedLevel1.type).toBe(expectedType);
      expect(serializedLevel1.message).toBe(outerMessage);
      expect(serializedLevel1.stack).toContain(
        `${expectedType}: ${outerMessage}`,
      );
      expect(serializedLevel1.cause).toEqual({
        type: 'SyntaxError',
        message: MALFORMED_JSON_MESSAGE,
        stack: `SyntaxError: ${MALFORMED_JSON_MESSAGE}`,
      });
      expect(JSON.stringify(serializedLevel1)).not.toContain(bodySentinel);

      const level2 = createOuter(
        outerMessage,
        new Error('Middle layer failure', { cause: parseErr }),
      );
      expect(isMalformedJsonBodyError(level2)).toBe(false);
      const serializedLevel2 = serializeError(level2);
      expect(serializedLevel2.type).toBe(expectedType);
      expect(serializedLevel2.message).toBe(outerMessage);
      expect(serializedLevel2.stack).toContain(
        `${expectedType}: ${outerMessage}`,
      );
      expect(serializedLevel2.cause?.type).toBe('Error');
      expect(serializedLevel2.cause?.message).toBe('Middle layer failure');
      expect(serializedLevel2.cause?.cause).toEqual({
        type: 'SyntaxError',
        message: MALFORMED_JSON_MESSAGE,
        stack: `SyntaxError: ${MALFORMED_JSON_MESSAGE}`,
      });
      expect(JSON.stringify(serializedLevel2)).not.toContain(bodySentinel);
    },
  );

  it('stops at a cycle of causes and tolerates throwing getters while looking for a malformed JSON error', () => {
    // The getter ends the chain on its own, so a missing guard fails instead of hanging.
    let reads = 0;
    const cyclic = new BadRequestException('cyclic');
    Object.defineProperty(cyclic, 'cause', {
      get: () => (++reads < 1000 ? cyclic : undefined),
    });

    expect(isMalformedJsonBodyError(cyclic)).toBe(false);
    expect(reads).toBe(1);

    const throwingCause = new BadRequestException('throwing cause');
    Object.defineProperty(throwingCause, 'cause', {
      get() {
        throw new Error('cause getter boom');
      },
    });
    expect(isMalformedJsonBodyError(throwingCause)).toBe(false);

    const throwingStatus = new HttpException('throwing getStatus', 400);
    Object.defineProperty(throwingStatus, 'getStatus', {
      value() {
        throw new Error('getStatus boom');
      },
    });
    expect(isMalformedJsonBodyError(throwingStatus)).toBe(false);
    expect(() => serializeError(throwingStatus)).not.toThrow();
  });
});
