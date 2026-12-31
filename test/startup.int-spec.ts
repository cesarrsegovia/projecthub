import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, inject, it } from 'vitest';
import { DatabaseProxy } from './support/database-proxy.js';

const PASSWORD = 'SecretStartupPass99';

/** Runs the real entry point in its own process, as `start:prod` does. */
async function startApplication(
  databaseUrl: string,
): Promise<{ exitCode: number | null; output: string }> {
  const child = spawn(
    process.execPath,
    ['--import', './typeorm-register.mjs', 'src/main.ts'],
    {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: '3102',
        LOG_LEVEL: 'info',
        DATABASE_URL: databaseUrl,
        APP_URL: 'https://app.projecthub.example',
        SMTP_URL: 'smtps://smtp.projecthub.example:465',
        MAIL_FROM: 'no-reply@projecthub.example',
      },
      timeout: 25_000,
    },
  );
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  await once(child, 'close');
  return { exitCode: child.exitCode, output };
}

function withPassword(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.password = PASSWORD;
  return url.href;
}

async function expectSafeFailure(
  databaseUrl: string,
  reason: string,
): Promise<void> {
  const { exitCode, output } = await startApplication(databaseUrl);

  expect(exitCode).toBe(1);
  expect(output).toContain(`Could not connect to the database${reason}`);
  expect(output).not.toContain(PASSWORD);
  expect(output).not.toContain('postgres://');
  expect(output).not.toContain('postgresql://');
}

// Concurrent because each test only waits for its own process.
describe.concurrent('Startup without a usable database', () => {
  it('fails with a clear message when the database is down', async () => {
    const proxy = new DatabaseProxy(inject('databaseUrl'));
    await proxy.start();
    const { url } = proxy;
    await proxy.stop();

    await expectSafeFailure(withPassword(url), ' (ECONNREFUSED)');
  });

  it('fails with a clear message when the credentials are invalid', async () => {
    await expectSafeFailure(withPassword(inject('databaseUrl')), ' (28P01)');
  });

  it('fails instead of waiting forever when the database does not answer', async () => {
    const proxy = new DatabaseProxy(inject('databaseUrl'));
    await proxy.start();
    proxy.freeze();
    try {
      await expectSafeFailure(
        withPassword(proxy.url),
        ' (Connection terminated due to connection timeout)',
      );
    } finally {
      await proxy.stop();
    }
  });
});
