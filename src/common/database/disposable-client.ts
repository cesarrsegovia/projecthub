import pg from 'pg';

/**
 * With `query_timeout`, `pg` rejects the query but keeps the connection, which
 * is still waiting for the answer, and the pool would lend it again. Ending the
 * client while a query is active destroys its socket. The pool then discards it
 * and a pending `ROLLBACK` fails at once instead of waiting for another timeout.
 */
export class DisposableClient extends pg.Client {
  // `never` is the only return type that fits every overload of `query`.
  override query(...args: unknown[]): never {
    const result: unknown = super.query(...(args as [string, unknown[]]));
    // With a callback there is no promise, but only `pool.query` uses that form
    // and it already discards the client when the query fails.
    if (result instanceof Promise) {
      result.catch((error: unknown) => {
        if (error instanceof Error && error.message === 'Query read timeout') {
          void this.end();
        }
      });
    }
    return result as never;
  }
}
