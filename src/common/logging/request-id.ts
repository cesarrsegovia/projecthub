import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID_PATTERN = /^[\x21-\x7E]{1,128}$/;

function extractIncomingRequestId(
  headerValue: string | string[] | undefined,
): string | null {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  return SAFE_REQUEST_ID_PATTERN.test(trimmed) ? trimmed : null;
}

export function resolveRequestId(
  req: IncomingMessage & { id?: unknown },
  res?: Pick<ServerResponse, 'getHeader' | 'setHeader' | 'headersSent'>,
): string {
  const existingResponseHeader = res?.getHeader(REQUEST_ID_HEADER);
  if (
    typeof existingResponseHeader === 'string' &&
    existingResponseHeader.length > 0
  ) {
    return existingResponseHeader;
  }

  let requestId: string;
  if (typeof req.id === 'string' && req.id.length > 0) {
    requestId = req.id;
  } else {
    requestId =
      extractIncomingRequestId(req.headers[REQUEST_ID_HEADER]) ?? randomUUID();
    req.id = requestId;
  }

  if (res && !res.headersSent) {
    res.setHeader(REQUEST_ID_HEADER, requestId);
  }

  return requestId;
}
