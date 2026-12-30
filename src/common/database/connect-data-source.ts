import { DataSource, TypeORMError, type DataSourceOptions } from 'typeorm';
import { isFixedClientMessage } from '../logging/index.js';
import { STARTUP_TIMEOUT_MS } from './database.timeouts.js';
import { withTimeout } from './with-timeout.js';

export class DatabaseConnectionError extends Error {
  constructor(reason?: string) {
    super(
      `Could not connect to the database${reason === undefined ? '' : ` (${reason})`}. Check that it is running and that DATABASE_URL is correct`,
    );
    this.name = 'DatabaseConnectionError';
  }
}

async function initialize(options: DataSourceOptions): Promise<DataSource> {
  const connecting = new DataSource(options).initialize();
  try {
    return await withTimeout(connecting, STARTUP_TIMEOUT_MS);
  } catch (error: unknown) {
    // After a timeout it may still connect, and nobody would close it.
    connecting
      .then((dataSource) => dataSource.destroy())
      .catch(() => undefined);
    throw error;
  }
}

/**
 * A failure here is printed by Nest's own console, before the application
 * logger and its sanitization are active. The original error is replaced, not
 * attached as `cause`, so nothing it carries can reach the output.
 */
export async function connectDataSource(
  options: DataSourceOptions,
): Promise<DataSource> {
  try {
    return await initialize(options);
  } catch (error: unknown) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (typeof code === 'string') {
      throw new DatabaseConnectionError(code);
    }
    if (typeof message === 'string' && isFixedClientMessage(message)) {
      throw new DatabaseConnectionError(message);
    }
    // Wrong entity definitions are not connection failures.
    if (error instanceof TypeORMError || error instanceof TypeError) {
      throw error;
    }
    throw new DatabaseConnectionError();
  }
}
