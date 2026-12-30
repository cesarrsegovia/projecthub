import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { Logger } from 'nestjs-pino';
import type { ClientBase } from 'pg';
import { DataSource } from 'typeorm';
import { PING_TIMEOUT_MS, withTimeout } from '../database/index.js';

const PING_QUERY = { text: 'SELECT 1', query_timeout: PING_TIMEOUT_MS };

/**
 * Terminus' own TypeORM indicator only reports the error message as text, which
 * cannot be sanitized. This one logs the error object.
 */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly healthIndicator: HealthIndicatorService,
    private readonly dataSource: DataSource,
    private readonly logger: Logger,
  ) {}

  async check() {
    const indicator = this.healthIndicator.check('database');
    try {
      // The query has its own limit; this one also covers waiting for the pool.
      await withTimeout(this.ping(), PING_TIMEOUT_MS);
      return indicator.up();
    } catch (error: unknown) {
      this.logger.error(
        { err: error },
        'Database readiness check failed',
        DatabaseHealthIndicator.name,
      );
      return indicator.down();
    }
  }

  // TypeORM cannot set a limit for a single query, but its driver can.
  private async ping(): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    try {
      const client = (await queryRunner.connect()) as ClientBase;
      await client.query(PING_QUERY);
    } finally {
      await queryRunner.release();
    }
  }
}
