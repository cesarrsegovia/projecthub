import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

describe('Database clean-up between tests', () => {
  const client = new pg.Client({ connectionString: inject('databaseUrl') });

  beforeAll(async () => {
    await client.connect();
    await client.query(`
      CREATE TABLE test_parents (id serial PRIMARY KEY);
      CREATE TABLE test_children (parent_id int NOT NULL REFERENCES test_parents);
    `);
  });

  afterAll(async () => {
    await client.query('DROP TABLE test_children, test_parents');
    await client.end();
  });

  // Both runs insert the same rows: the second one only passes if the first
  // one left nothing behind, not even the sequence value.
  it.each([1, 2])('starts from an empty database (run %i)', async () => {
    const { rows } = await client.query(
      'INSERT INTO test_parents DEFAULT VALUES RETURNING id',
    );
    await client.query('INSERT INTO test_children VALUES (1)');
    const children = await client.query('SELECT * FROM test_children');

    expect(rows).toEqual([{ id: 1 }]);
    expect(children.rowCount).toBe(1);
  });

  it('keeps the migrations history table', async () => {
    const { rows } = await client.query(
      "SELECT to_regclass('public.migrations') IS NOT NULL AS present",
    );
    expect(rows).toEqual([{ present: true }]);
  });
});
