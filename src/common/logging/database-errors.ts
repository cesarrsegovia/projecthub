import { inspect, type InspectOptions } from 'node:util';
import pg from 'pg';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';

export interface SafeDatabaseError {
  type: string;
  message: string;
  stack?: string;
  code?: string;
  constraint?: string;
  table?: string;
  column?: string;
}

const DATABASE_ERROR_CLASSES = [
  QueryFailedError,
  EntityNotFoundError,
  pg.DatabaseError,
];
const SCHEMA_KEYS = ['code', 'constraint', 'table', 'column'] as const;
const STACK_FRAME_PATTERN = /^\s+at /;

// Fixed texts thrown by the installed `pg` and `pg-pool`: they carry no data and
// tell a timeout from a lost connection, which have no SQLSTATE code.
const FIXED_CLIENT_MESSAGES: ReadonlySet<string> = new Set([
  'timeout expired',
  'timeout exceeded when trying to connect',
  'Connection terminated',
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'Query read timeout',
  'Client has encountered a connection error and is not queryable',
  'Client was closed and is not queryable',
  'Cannot use a pool after calling end on the pool',
]);

export function isFixedClientMessage(message: string): boolean {
  return FIXED_CLIENT_MESSAGES.has(message);
}

export function isDatabaseError(value: unknown): value is Error {
  return DATABASE_ERROR_CLASSES.some((type) => value instanceof type);
}

// The original message may span several lines, even ones that look like frames.
function extractStackFrames(stack: string, message: string): string[] {
  const start = stack.indexOf(message);
  const remainder = start === -1 ? stack : stack.slice(start + message.length);
  const lines = remainder.split(/\r?\n/);
  const lastOtherLine = lines.findLastIndex(
    (line) => !STACK_FRAME_PATTERN.test(line),
  );
  return lines.slice(lastOtherLine + 1);
}

function toSafeMessage(error: Error, code: string | undefined): string {
  if (error instanceof EntityNotFoundError) {
    return 'Entity not found';
  }
  if (code !== undefined) {
    return `Database error (${code})`;
  }
  return isFixedClientMessage(error.message) ? error.message : 'Database error';
}

// Limitation: `error.message` or `error.stack` logged as strings, or a copy such
// as `{ ...error }`, cannot be sanitized. Always log the error object itself.
export function toSafeDatabaseError(error: Error): SafeDatabaseError {
  const type = error.constructor.name;
  const schema: Partial<Record<(typeof SCHEMA_KEYS)[number], string>> = {};
  for (const key of SCHEMA_KEYS) {
    const value = (error as unknown as Record<string, unknown>)[key];
    if (typeof value === 'string' && value.length > 0) {
      schema[key] = value;
    }
  }

  const message = toSafeMessage(error, schema.code);

  return {
    type,
    message,
    ...(typeof error.stack === 'string'
      ? {
          stack: [
            `${type}: ${message}`,
            ...extractStackFrames(error.stack, error.message),
          ].join('\n'),
        }
      : {}),
    ...schema,
  };
}

function inspectSafeDatabaseError(
  error: Error,
  options: InspectOptions,
): string {
  const { type, message, stack, ...schema } = toSafeDatabaseError(error);
  const summary = stack ?? `${type}: ${message}`;
  return Object.keys(schema).length === 0
    ? summary
    : `${summary} ${inspect(schema, options)}`;
}

// JSON.stringify honours toJSON under any key, depth or child logger, and
// util.inspect (`console`, Nest's own logger) honours inspect.custom. Node
// ignores the latter when it prints an uncaught error: see process-errors.ts.
// Runs once, when the module loads.
for (const { prototype } of DATABASE_ERROR_CLASSES) {
  Object.defineProperties(prototype, {
    toJSON: {
      configurable: true,
      writable: true,
      value(this: Error): SafeDatabaseError {
        return toSafeDatabaseError(this);
      },
    },
    [inspect.custom]: {
      configurable: true,
      writable: true,
      value(this: Error, _depth: number, options: InspectOptions): string {
        return inspectSafeDatabaseError(this, options);
      },
    },
  });
}
