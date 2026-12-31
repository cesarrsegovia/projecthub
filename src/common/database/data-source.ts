import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { validateDatabaseUrl } from '../config/env.validation.js';
import { buildDatabaseOptions, migrationFiles } from './database.options.js';

// Only for the TypeORM CLI. Like the application, it reads `.env` except in
// tests, and existing environment variables take precedence.
if (process.env['NODE_ENV'] !== 'test' && existsSync('.env')) {
  process.loadEnvFile('.env');
}

// The same patterns work from `src` (.ts) and from `dist` (.js).
export default new DataSource({
  ...buildDatabaseOptions(validateDatabaseUrl(process.env)),
  entities: [
    join(
      import.meta.dirname,
      '../../modules/*/persistence/**/*.entity.{ts,js}',
    ),
  ],
  migrations: [migrationFiles(join(import.meta.dirname, 'migrations'))],
});
