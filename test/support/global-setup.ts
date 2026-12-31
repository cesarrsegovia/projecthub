import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { runMigrations } from './run-migrations.js';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    smtpUrl: string;
    mailpitUrl: string;
  }
}

const POSTGRES_IMAGE = 'postgres:18';
const MAILPIT_IMAGE = 'axllent/mailpit:v1.35.1';
const MAILPIT_SMTP_PORT = 1025;
const MAILPIT_HTTP_PORT = 8025;

function formatHost(host: string): string {
  return host.includes(':') ? `[${host}]` : host;
}

export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const [postgresResult, mailpitResult] = await Promise.allSettled([
    new PostgreSqlContainer(POSTGRES_IMAGE).start(),
    new GenericContainer(MAILPIT_IMAGE)
      .withExposedPorts(MAILPIT_SMTP_PORT, MAILPIT_HTTP_PORT)
      .withWaitStrategy(
        Wait.forAll([
          Wait.forListeningPorts(),
          Wait.forHttp('/readyz', MAILPIT_HTTP_PORT).forStatusCode(200),
        ]),
      )
      .start(),
  ]);

  if (postgresResult.status === 'rejected') {
    if (mailpitResult.status === 'fulfilled') {
      await mailpitResult.value.stop().catch(() => undefined);
    }
    throw postgresResult.reason;
  }

  if (mailpitResult.status === 'rejected') {
    await postgresResult.value.stop().catch(() => undefined);
    throw mailpitResult.reason;
  }

  const postgres = postgresResult.value;
  const mailpit = mailpitResult.value;

  try {
    const databaseUrl = postgres.getConnectionUri();
    const mailpitHost = formatHost(mailpit.getHost());
    const smtpUrl = `smtp://${mailpitHost}:${mailpit.getMappedPort(MAILPIT_SMTP_PORT)}`;
    const mailpitUrl = `http://${mailpitHost}:${mailpit.getMappedPort(MAILPIT_HTTP_PORT)}`;

    await runMigrations({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
    });

    project.provide('databaseUrl', databaseUrl);
    project.provide('smtpUrl', smtpUrl);
    project.provide('mailpitUrl', mailpitUrl);
  } catch (error: unknown) {
    await Promise.allSettled([postgres.stop(), mailpit.stop()]);
    throw error;
  }

  return async () => {
    await Promise.allSettled([postgres.stop(), mailpit.stop()]);
  };
}
