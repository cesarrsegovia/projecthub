import pg from 'pg';
import { afterAll, beforeEach, inject } from 'vitest';

// One connection, so that the clean-ups of concurrent tests are queued.
const pool = new pg.Pool({ connectionString: inject('databaseUrl'), max: 1 });

beforeEach(async () => {
  const { rows } = await pool.query<{ tables: string | null }>(
    `SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') AS tables
     FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> 'migrations'`,
  );
  const tables = rows[0]?.tables;
  if (typeof tables === 'string') {
    await pool.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
  }
});

afterAll(async () => {
  await pool.end();
});
