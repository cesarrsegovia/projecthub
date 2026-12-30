import 'reflect-metadata';
import { PinoLogger } from 'nestjs-pino';
import { pino } from 'pino';
import { createApp } from './app.setup.js';
import { AppConfigService } from './common/config/index.js';
import {
  buildLoggerOptions,
  installFatalErrorHandlers,
} from './common/logging/index.js';

// Used only until the application creates its own logger.
const startupLogger = pino(buildLoggerOptions('info'), process.stdout);
// `root` is typed as always set, but it is not before the module starts.
function findRootLogger(): Partial<typeof PinoLogger>['root'] {
  return PinoLogger.root;
}
const reportFatalError = installFatalErrorHandlers(
  () => findRootLogger() ?? startupLogger,
);

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get(AppConfigService);
  await app.listen(config.port);
}

bootstrap().catch((error: unknown) => {
  reportFatalError(error, 'Application failed to start');
});
