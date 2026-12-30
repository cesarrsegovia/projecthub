import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { expect, inject, it } from 'vitest';
import {
  buildDatabaseOptions,
  migrationFiles,
} from '../src/common/database/database.options.js';

it('loads the migrations of a directory but not their tests', async () => {
  const dataSource = await new DataSource({
    ...buildDatabaseOptions(inject('databaseUrl')),
    migrations: [
      migrationFiles(join(import.meta.dirname, 'fixtures/migrations')),
    ],
  }).initialize();
  const names = dataSource.migrations.map(
    (migration) => migration.constructor.name,
  );
  await dataSource.destroy();

  expect(names).toEqual(['CreateProbe1700000000000']);
});
