import { serializeError } from './serializers.js';

const EXIT_TIMEOUT_MS = 1_000;

export interface FatalLogger {
  fatal(fields: object, message: string): void;
}

export interface FatalProcess {
  on(
    event: 'unhandledRejection' | 'uncaughtException',
    listener: (error: unknown) => void,
  ): unknown;
  exit(code: number): void;
  stdout: { write(chunk: string, callback: () => void): unknown };
}

export type ReportFatalError = (error: unknown, message: string) => void;

const installed = new WeakMap<FatalProcess, ReportFatalError>();

// Node prints an error nobody handled with `util.inspect`, which ignores
// `toJSON` and would show queries and parameters.
export function installFatalErrorHandlers(
  getLogger: () => FatalLogger,
  target: FatalProcess = process,
): ReportFatalError {
  const existing = installed.get(target);
  if (existing !== undefined) {
    return existing;
  }

  let exiting = false;
  const report: ReportFatalError = (error, message) => {
    // Later errors are swallowed so that they cannot cut the first line short.
    if (exiting) {
      return;
    }
    exiting = true;

    const timeout = setTimeout(() => {
      target.exit(1);
    }, EXIT_TIMEOUT_MS);
    const exit = () => {
      clearTimeout(timeout);
      target.exit(1);
    };

    try {
      getLogger().fatal({ err: serializeError(error) }, message);
    } catch {
      // There is nothing left to report with.
    }
    // `process.exit` drops whatever an asynchronous stdout has not written yet.
    target.stdout.write('', exit);
  };

  target.on('unhandledRejection', (reason) => {
    report(reason, 'Unhandled promise rejection');
  });
  target.on('uncaughtException', (error) => {
    report(error, 'Uncaught exception');
  });
  installed.set(target, report);
  return report;
}
