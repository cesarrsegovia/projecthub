import { EventEmitter } from 'node:events';
import pg from 'pg';
import pino from 'pino';
import { QueryFailedError } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  // Emitting on the real process would also reach Vitest's own handlers.
  const events = new EventEmitter();
  vi.spyOn(process, 'on').mockImplementation((event, listener) => {
    events.on(event, listener);
    return process;
  });
  const exit = vi
    .spyOn(process, 'exit')
    .mockImplementation(() => undefined as never);
  const flushes: Array<() => void> = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((_chunk, callback) => {
    // The types only describe the overload with an encoding.
    flushes.push(callback as unknown as () => void);
    return true;
  });
  const flush = () => {
    flushes.splice(0).forEach((callback) => {
      callback();
    });
  };

  return { lines, logger, events, exit, flush };
}

describe('fatal error handlers', () => {
  // A real exit timer left pending by a test would end Vitest's own process.
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['unhandledRejection', 'Unhandled promise rejection'],
    ['uncaughtException', 'Uncaught exception'],
  ])(
    'logs %s as fatal and exits with code 1 once the line is flushed',
    (event, message) => {
      const { lines, logger, events, exit, flush } = createHarness();
      installFatalErrorHandlers(() => logger);

      events.emit(event, createQueryError());

      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? '')).toMatchObject({
        level: pino.levels.values['fatal'],
        msg: message,
        err: { type: 'QueryFailedError', message: 'Database error' },
      });
      expect(lines[0]).not.toContain(SECRET);
      expect(exit).not.toHaveBeenCalled();

      flush();

      expect(exit.mock.calls).toEqual([[1]]);
    },
  );

  it('logs a reason that is not an error', () => {
    const { lines, logger, events } = createHarness();
    installFatalErrorHandlers(() => logger);

    events.emit('unhandledRejection', undefined);

    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      err: { type: 'NonError', message: 'undefined' },
    });
  });

  it('ignores a second error while exiting', () => {
    const { lines, logger, events, exit, flush } = createHarness();
    installFatalErrorHandlers(() => logger);

    events.emit('unhandledRejection', new Error('first'));
    events.emit('uncaughtException', new Error('second'));
    flush();

    expect(lines).toHaveLength(1);
    expect(exit.mock.calls).toEqual([[1]]);
  });

  it('exits even if logging throws', () => {
    const { events, exit, flush } = createHarness();
    installFatalErrorHandlers(() => {
      throw new Error('logger failure');
    });

    expect(() =>
      events.emit('uncaughtException', new Error('x')),
    ).not.toThrow();
    flush();

    expect(exit.mock.calls).toEqual([[1]]);
  });

  it('exits even if stdout never drains', () => {
    const { logger, events, exit } = createHarness();
    installFatalErrorHandlers(() => logger);

    events.emit('uncaughtException', new Error('x'));
    vi.advanceTimersByTime(2_000);

    expect(exit.mock.calls).toEqual([[1]]);
  });
});
