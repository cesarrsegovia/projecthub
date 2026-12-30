export const CONNECT_TIMEOUT_MS = 5_000;
/** Everything the application does with the database before it can start. */
export const STARTUP_TIMEOUT_MS = 10_000;
/**
 * Enforced by PostgreSQL, which would otherwise keep running a query that the
 * client has abandoned. Lower than the client's limit, which is only reached
 * when PostgreSQL does not answer.
 */
export const STATEMENT_TIMEOUT_MS = 25_000;
export const QUERY_TIMEOUT_MS = 30_000;
/** Also enforced by PostgreSQL. Not lower than the limit of a query. */
export const IDLE_IN_TRANSACTION_TIMEOUT_MS = 30_000;
export const PING_TIMEOUT_MS = 1_000;
