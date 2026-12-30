import 'reflect-metadata';
import { createApp } from './app.setup.js';
import { AppConfigService } from './common/config/index.js';

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get(AppConfigService);
  await app.listen(config.port);
}

bootstrap().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'Application failed to start';
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
