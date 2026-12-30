import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

// The real CLI, with the same arguments as the `migration:run` script.
async function runMigrations(databaseUrl: string): Promise<void> {
  await promisify(execFile)(
    process.execPath,
    [
      '--import',
      './typeorm-register.mjs',
      './node_modules/typeorm/cli.js',
      'migration:run',
      '-d',
      'src/common/database/data-source.ts',
    ],
    {
      env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: databaseUrl },
    },
  );
}

export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer('postgres:18').start();
  try {
    const databaseUrl = container.getConnectionUri();
    await runMigrations(databaseUrl);
    project.provide('databaseUrl', databaseUrl);
  } catch (error: unknown) {
    await container.stop();
    throw error;
  }
  return async () => {
    await container.stop();
  };
}
