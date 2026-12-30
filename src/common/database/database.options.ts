import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import { CONNECT_TIMEOUT_MS } from './database.timeouts.js';
import { SnakeCaseNamingStrategy } from './snake-case.naming-strategy.js';

/** Options shared by the application and the TypeORM CLI. */
export function buildDatabaseOptions(databaseUrl: string) {
  return {
    type: 'postgres',
    url: databaseUrl,
    synchronize: false,
    migrationsRun: false,
    // TypeORM would run CREATE EXTENSION when connecting. `pgcrypto` only makes
    // it use gen_random_uuid(), which PostgreSQL includes: it is not installed.
    installExtensions: false,
    uuidExtension: 'pgcrypto',
    logging: false,
    namingStrategy: new SnakeCaseNamingStrategy(),
    connectTimeoutMS: CONNECT_TIMEOUT_MS,
  } satisfies DataSourceOptions;
}

/** Matches `.ts` in `src` and `.js` in `dist`, but no tests. */
export function migrationFiles(directory: string): string {
  return join(directory, '!(*.spec).{ts,js}');
}
