import { serializeError } from './serializers.js';

const EXIT_TIMEOUT_MS = 1_000;

interface FatalLogger {
  fatal(fields: object, message: string): void;
}

type ReportFatalError = (error: unknown, message: string) => void;

// Node prints an error nobody handled with `util.inspect`, which ignores
// `toJSON` and would show queries and parameters. Call it only once.
export function installFatalErrorHandlers(
  getLogger: () => FatalLogger,
): ReportFatalError {
  let exiting = false;
  const report: ReportFatalError = (error, message) => {
    // Later errors are swallowed so that they cannot cut the first line short.
    if (exiting) {
      return;
    }
    exiting = true;

    const timeout = setTimeout(() => {
      process.exit(1);
    }, EXIT_TIMEOUT_MS);
    const exit = () => {
      clearTimeout(timeout);
      process.exit(1);
    };

    try {
      getLogger().fatal({ err: serializeError(error) }, message);
    } catch {
      // There is nothing left to report with.
    }
    // `process.exit` drops whatever an asynchronous stdout has not written yet.
    process.stdout.write('', exit);
  };

  process.on('unhandledRejection', (reason) => {
    report(reason, 'Unhandled promise rejection');
  });
  process.on('uncaughtException', (error) => {
    report(error, 'Uncaught exception');
  });
  return report;
}
