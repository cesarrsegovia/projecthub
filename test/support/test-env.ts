import { afterEach, beforeEach, inject } from 'vitest';

/** Returns the function that restores `process.env`. */
export function setTestEnv(variables: Record<string, string> = {}): () => void {
  const original = { ...process.env };
  Object.assign(process.env, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: inject('databaseUrl'),
    ...variables,
  });
  return () => {
    process.env = original;
  };
}

/**
 * Sets the variables before each test and restores them after it. Call it
 * before any other hook: Vitest runs the `afterEach` in reverse order, so the
 * application closes with the variables it started with.
 */
export function useTestEnv(variables?: Record<string, string>): void {
  let restore: () => void;
  beforeEach(() => {
    restore = setTestEnv(variables);
  });
  afterEach(() => {
    restore();
  });
}
