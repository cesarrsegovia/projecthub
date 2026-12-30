import { IncomingMessage, type ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { resolveRequestId } from './request-id.js';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMockReqRes(headerValue: string) {
  const req = new IncomingMessage(new Socket());
  req.headers = { 'x-request-id': headerValue };

  const responseHeaders: Record<string, string> = {};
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

describe('resolveRequestId', () => {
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
});
