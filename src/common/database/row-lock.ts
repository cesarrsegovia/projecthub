/**
 * `'exclusive'`, to change the row. `'shared'`, so that it does not change
 * until the transaction ends (ADR-0006).
 */
export type LockMode = 'exclusive' | 'shared';

/** The end of a `SELECT` that locks the rows it finds. */
export function toLockClause(mode: LockMode): string {
  return mode === 'exclusive' ? 'FOR UPDATE' : 'FOR SHARE';
}
