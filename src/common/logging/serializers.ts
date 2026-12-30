import type {
  IncomingHttpHeaders,
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from 'node:http';
import { HttpException, HttpStatus } from '@nestjs/common';
import { isDatabaseError, toSafeDatabaseError } from './database-errors.js';

export const MALFORMED_JSON_MESSAGE = 'Malformed JSON in request body';

const HTTP_BAD_REQUEST: number = HttpStatus.BAD_REQUEST;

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
  constraint?: string;
  table?: string;
  column?: string;
  cause?: SerializedError;
  errors?: SerializedError[];
}

const MAX_ERROR_DEPTH = 10;
const alreadySerialized = new WeakSet<object>();

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isError(value: unknown): value is Error {
  return value instanceof Error;
}

function readProperty(source: object, key: string): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function isJsonParseError(err: object): boolean {
  if (readProperty(err, 'type') === 'entity.parse.failed') {
    return true;
  }
  try {
    return (
      err instanceof SyntaxError &&
      readProperty(err, 'status') === HTTP_BAD_REQUEST
    );
  } catch {
    return false;
  }
}

function isBadRequestHttpException(err: object): boolean {
  try {
    return err instanceof HttpException && err.getStatus() === HTTP_BAD_REQUEST;
  } catch {
    return false;
  }
}

export function isMalformedJsonBodyError(err: unknown): boolean {
  if (!isObject(err)) {
    return false;
  }
  if (isJsonParseError(err)) {
    return true;
  }
  if (!isBadRequestHttpException(err)) {
    return false;
  }

  const seen = new Set<object>([err]);
  let current = readProperty(err, 'cause');

  while (isObject(current) && !seen.has(current)) {
    seen.add(current);
    if (isJsonParseError(current)) {
      return true;
    }
    current = readProperty(current, 'cause');
  }

  return false;
}

/** Also removes the fragment. */
export function stripQueryString(rawUrl: string | undefined): string {
  return rawUrl?.split(/[?#]/, 1)[0] ?? '';
}

function sanitizeRequestHeaders(
  headers: IncomingHttpHeaders,
): IncomingHttpHeaders {
  const sanitized: IncomingHttpHeaders = { ...headers };
  for (const key of Object.keys(sanitized)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'referer' || lowerKey === 'referrer') {
      const headerValue = sanitized[key];
      if (typeof headerValue === 'string') {
        sanitized[key] = stripQueryString(headerValue);
      } else if (Array.isArray(headerValue)) {
        sanitized[key] = headerValue.map((item) => stripQueryString(item));
      }
    }
  }
  return sanitized;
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
    id: req.id,
    method: req.method,
    url: stripQueryString(rawUrl),
    headers: sanitizeRequestHeaders(req.headers),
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

function describeError(
  err: unknown,
  ancestors: readonly object[],
): SerializedError {
  if (!isObject(err)) {
    return { type: 'NonError', message: String(err) };
  }
  if (ancestors.includes(err)) {
    return { type: 'CircularError', message: '[Circular]' };
  }
  if (ancestors.length >= MAX_ERROR_DEPTH) {
    return { type: 'TruncatedError', message: '[Truncated]' };
  }
  if (isDatabaseError(err)) {
    return toSafeDatabaseError(err);
  }

  const { name } = (readProperty(err, 'constructor') ?? {}) as {
    name?: unknown;
  };
  const type = typeof name === 'string' && name.length > 0 ? name : 'Error';
  if (isMalformedJsonBodyError(err)) {
    return {
      type,
      message: MALFORMED_JSON_MESSAGE,
      stack: `${type}: ${MALFORMED_JSON_MESSAGE}`,
    };
  }

  const message = readProperty(err, 'message');
  const stack = readProperty(err, 'stack');
  const code = readProperty(err, 'code');
  const cause = readProperty(err, 'cause');
  const errors =
    err instanceof AggregateError ? readProperty(err, 'errors') : undefined;
  const path = [...ancestors, err];

  return {
    type,
    message: typeof message === 'string' ? message : '',
    ...(typeof stack === 'string' ? { stack } : {}),
    ...(typeof code === 'string' || typeof code === 'number' ? { code } : {}),
    ...(cause !== undefined ? { cause: describeError(cause, path) } : {}),
    ...(Array.isArray(errors)
      ? { errors: errors.map((inner) => describeError(inner, path)) }
      : {}),
  };
}

export function serializeError(err: unknown): SerializedError {
  // The hook serializes `err` first and Pino then calls this serializer again.
  if (isObject(err) && alreadySerialized.has(err)) {
    return err as SerializedError;
  }
  const serialized = describeError(err, []);
  alreadySerialized.add(serialized);
  return serialized;
}

function sanitizeFields(fields: object, errorArgument?: Error): object {
  const replaced: Record<string, SerializedError> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (isError(value)) {
      replaced[key] = serializeError(value);
    }
  }
  if (errorArgument !== undefined && !('err' in fields)) {
    replaced['err'] = serializeError(errorArgument);
  }
  if (Object.keys(replaced).length === 0) {
    return fields;
  }
  // Keeps the prototype: Pino uses it to recognize HTTP requests and responses.
  return Object.create(Object.getPrototypeOf(fields) as object | null, {
    ...Object.getOwnPropertyDescriptors(fields),
    ...Object.getOwnPropertyDescriptors(replaced),
  }) as object;
}

function sanitizeLogArguments(args: readonly unknown[]): unknown[] {
  const [first, ...rest] = args;
  const errorArgument = rest.find(isError);
  const safeRest = rest.map((arg) =>
    isError(arg) ? serializeError(arg) : arg,
  );

  if (isError(first)) {
    return [{ err: serializeError(first) }, ...safeRest];
  }
  if (isObject(first)) {
    return [sanitizeFields(first, errorArgument), ...safeRest];
  }
  // Pino drops an error that follows the message unless it is a field.
  return errorArgument === undefined
    ? [...args]
    : [{ err: serializeError(errorArgument) }, first, ...safeRest];
}

function findLoggedError(args: readonly unknown[]): unknown {
  const [first] = args;
  if (isError(first)) {
    return first;
  }
  const field = isObject(first) ? readProperty(first, 'err') : undefined;
  return field ?? args.find(isError);
}

export function writeSafeLog(
  args: readonly unknown[],
  write: (safeArgs: unknown[]) => void,
): void {
  try {
    write(sanitizeLogArguments(args));
  } catch {
    // A log call must never break its caller, e.g. because of a throwing getter.
    const failure = { logFailure: 'Log fields could not be serialized' };
    const message = args.find((arg) => typeof arg === 'string');
    try {
      const error = findLoggedError(args);
      write([
        error === undefined
          ? failure
          : { ...failure, err: serializeError(error) },
        message,
      ]);
    } catch {
      write([failure, message]);
    }
  }
}
