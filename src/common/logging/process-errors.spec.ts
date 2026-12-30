import { EventEmitter } from 'node:events';
import pg from 'pg';
import pino from 'pino';
import { QueryFailedError } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLoggerOptions, installFatalErrorHandlers } from './index.js';

const SECRET = 'persona@ejemplo.com';

function createQueryError(): Error {
  return new QueryFailedError(
    `SELECT * FROM "users" WHERE "email" = '${SECRET}'`,
    [SECRET],
    new pg.DatabaseError(`duplicate key "${SECRET}"`, 1, 'error'),
  );
}

function createHarness() {
  const lines: string[] = [];
  const logger = pino(buildLoggerOptions('info'), {
    write: (line: string) => {
      lines.push(line);
    },
  });
  const flushes: Array<() => void> = [];
  const target = Object.assign(new EventEmitter(), {
    exit: vi.fn<(code: number) => void>(),
    stdout: {
      write: (_chunk: string, callback: () => void) => {
        flushes.push(callback);
      },
    },
  });
  const flush = () => {
    flushes.splice(0).forEach((callback) => {
      callback();
    });
  };

  return { lines, logger, target, flush };
}

describe('fatal error handlers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['unhandledRejection', 'Unhandled promise rejection'],
    ['uncaughtException', 'Uncaught exception'],
  ])(
    'logs %s as fatal and exits with code 1 once the line is flushed',
    (event, message) => {
      const { lines, logger, target, flush } = createHarness();
      installFatalErrorHandlers(() => logger, target);

      target.emit(event, createQueryError());

      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? '')).toMatchObject({
        level: pino.levels.values['fatal'],
        msg: message,
        err: { type: 'QueryFailedError', message: 'Database error' },
      });
      expect(lines[0]).not.toContain(SECRET);
      expect(target.exit).not.toHaveBeenCalled();

      flush();

      expect(target.exit.mock.calls).toEqual([[1]]);
    },
  );

  it('logs a reason that is not an error', () => {
    const { lines, logger, target } = createHarness();
    installFatalErrorHandlers(() => logger, target);

    target.emit('unhandledRejection', undefined);

    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      err: { type: 'NonError', message: 'undefined' },
    });
  });

  it('ignores a second error while exiting', () => {
    const { lines, logger, target, flush } = createHarness();
    installFatalErrorHandlers(() => logger, target);

    target.emit('unhandledRejection', new Error('first'));
    target.emit('uncaughtException', new Error('second'));
    flush();

    expect(lines).toHaveLength(1);
    expect(target.exit.mock.calls).toEqual([[1]]);
  });

  it('exits even if logging throws', () => {
    const { target, flush } = createHarness();
    installFatalErrorHandlers(() => {
      throw new Error('logger failure');
    }, target);

    expect(() =>
      target.emit('uncaughtException', new Error('x')),
    ).not.toThrow();
    flush();

    expect(target.exit.mock.calls).toEqual([[1]]);
  });

  it('exits even if stdout never drains', () => {
    vi.useFakeTimers();
    const { logger, target } = createHarness();
    installFatalErrorHandlers(() => logger, target);

    target.emit('uncaughtException', new Error('x'));
    vi.advanceTimersByTime(2_000);

    expect(target.exit.mock.calls).toEqual([[1]]);
  });

  it('installs the handlers only once', () => {
    const { logger, target } = createHarness();
    const first = installFatalErrorHandlers(() => logger, target);
    const second = installFatalErrorHandlers(() => logger, target);

    expect(second).toBe(first);
    expect(target.listenerCount('unhandledRejection')).toBe(1);
    expect(target.listenerCount('uncaughtException')).toBe(1);
  });
});
