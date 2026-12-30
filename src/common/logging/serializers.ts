import type {
  IncomingHttpHeaders,
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from 'node:http';

export const MALFORMED_JSON_MESSAGE = 'Malformed JSON in request body';

export interface SerializedRequest {
  id: unknown;
  method: string | undefined;
  url: string;
  headers: IncomingHttpHeaders;
  remoteAddress?: string;
  remotePort?: number;
}

export interface SerializedResponse {
  statusCode: number;
  headers: OutgoingHttpHeaders;
}

export interface SerializedError {
  type: string;
  message: string;
  stack?: string;
  code?: string | number;
  cause?: SerializedError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isMalformedJsonBodyError(err: unknown): boolean {
  if (!isRecord(err)) {
    return false;
  }
  if (err['type'] === 'entity.parse.failed') {
    return true;
  }
  if (err instanceof SyntaxError && err['status'] === 400) {
    return true;
  }
  if (isRecord(err['cause'])) {
    return isMalformedJsonBodyError(err['cause']);
  }
  return false;
}

export function stripQueryString(rawUrl: string | undefined): string {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return '';
  }
  const queryIndex = rawUrl.indexOf('?');
  const withoutQuery = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex);
  const hashIndex = withoutQuery.indexOf('#');
  return hashIndex === -1 ? withoutQuery : withoutQuery.slice(0, hashIndex);
}

export function serializeRequest(
  req: IncomingMessage & { id?: unknown; originalUrl?: unknown },
): SerializedRequest {
  const rawUrl =
    typeof req.originalUrl === 'string' && req.originalUrl.length > 0
      ? req.originalUrl
      : req.url;

  const remoteAddress = req.socket.remoteAddress;
  const remotePort = req.socket.remotePort;

  return {
    id: typeof req.id === 'function' ? (req.id as () => unknown)() : req.id,
    method: req.method,
    url: stripQueryString(rawUrl),
    headers: { ...req.headers },
    ...(remoteAddress !== undefined ? { remoteAddress } : {}),
    ...(remotePort !== undefined ? { remotePort } : {}),
  };
}

export function serializeResponse(res: ServerResponse): SerializedResponse {
  return {
    statusCode: res.statusCode,
    headers:
      typeof res.getHeaders === 'function' ? { ...res.getHeaders() } : {},
  };
}

function serializeErrorInternal(
  err: unknown,
  seen: Set<object>,
): SerializedError {
  if (!isRecord(err)) {
    return {
      type: 'Error',
      message: typeof err === 'string' ? err : 'Non-Error value thrown',
    };
  }

  if (seen.has(err)) {
    return {
      type: 'CircularError',
      message: '[Circular]',
    };
  }
  seen.add(err);

  const ctorName =
    typeof err.constructor === 'function' &&
    err.constructor.name.length > 0 &&
    err.constructor.name !== 'Object'
      ? err.constructor.name
      : undefined;
  const fallbackName =
    typeof err['name'] === 'string' && err['name'].length > 0
      ? err['name']
      : 'Error';
  const type = ctorName ?? fallbackName;

  const malformedJson = isMalformedJsonBodyError(err);
  const message = malformedJson
    ? MALFORMED_JSON_MESSAGE
    : typeof err['message'] === 'string'
      ? err['message']
      : '';

  const stack = malformedJson
    ? `${type}: ${MALFORMED_JSON_MESSAGE}`
    : typeof err['stack'] === 'string'
      ? err['stack']
      : undefined;

  const rawCode = err['code'];
  const code =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? rawCode
      : undefined;

  const serialized: SerializedError = {
    type,
    message,
    ...(stack !== undefined ? { stack } : {}),
    ...(code !== undefined ? { code } : {}),
  };

  if (isRecord(err['cause'])) {
    serialized.cause = serializeErrorInternal(err['cause'], seen);
  }

  return serialized;
}

export function serializeError(err: unknown): SerializedError {
  return serializeErrorInternal(err, new Set<object>());
}
