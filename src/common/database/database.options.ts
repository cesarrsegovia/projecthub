import { join } from 'node:path';
import pg from 'pg';
import type { DataSourceOptions } from 'typeorm';
import { CONNECT_TIMEOUT_MS } from './database.timeouts.js';
import { SnakeCaseNamingStrategy } from './snake-case.naming-strategy.js';

const DATE_ARRAY_OID = 1182;
const TEXT_ARRAY_OID = 1009;
const setTypeParser = pg.types.setTypeParser as (
  oid: number,
  parse: (value: string) => unknown,
) => void;
const getTypeParser = pg.types.getTypeParser as (
  oid: number,
) => (value: string) => unknown;

// `pg` turns `DATE` into a `Date` at midnight in the server's time zone, which
// can shift the calendar day. Keep `YYYY-MM-DD` strings everywhere.
pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);
setTypeParser(DATE_ARRAY_OID, getTypeParser(TEXT_ARRAY_OID));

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
