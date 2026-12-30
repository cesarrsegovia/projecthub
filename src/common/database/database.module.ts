import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Logger } from 'nestjs-pino';
import type { DataSourceOptions } from 'typeorm';
import { AppConfigService } from '../config/index.js';
import { LoggingModule } from '../logging/index.js';
import { connectDataSource } from './connect-data-source.js';
import { buildDatabaseOptions } from './database.options.js';
import {
  IDLE_IN_TRANSACTION_TIMEOUT_MS,
  QUERY_TIMEOUT_MS,
  STATEMENT_TIMEOUT_MS,
} from './database.timeouts.js';
import { DisposableClient } from './disposable-client.js';
import { TransactionRunner } from './transaction-runner.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [LoggingModule],
      inject: [AppConfigService, Logger],
      useFactory: (config: AppConfigService, logger: Logger) => ({
        ...buildDatabaseOptions(config.databaseUrl),
        autoLoadEntities: true,
        // Passed to the pool. Migrations do not use them: they have no limit.
        extra: {
          Client: DisposableClient,
          query_timeout: QUERY_TIMEOUT_MS,
          statement_timeout: STATEMENT_TIMEOUT_MS,
          idle_in_transaction_session_timeout: IDLE_IN_TRANSACTION_TIMEOUT_MS,
        },
        poolErrorHandler: (error: unknown) => {
          logger.warn(
            { err: error },
            'Idle database connection lost',
            'DatabaseModule',
          );
        },
        // Fail at once with a clear message: restarting is up to the platform.
        retryAttempts: 1,
      }),
      dataSourceFactory: (options) =>
        connectDataSource(options as DataSourceOptions),
    }),
  ],
  providers: [TransactionRunner],
  exports: [TransactionRunner],
})
export class DatabaseModule {}
