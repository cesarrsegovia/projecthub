import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { assertValidActivityAction } from '../domain/activity-record.js';
import { ActivityLogsRepository } from '../persistence/activity-logs.repository.js';
import type { RecordActivityInput } from './activity.types.js';

/**
 * Records an activity entry inside the caller's transaction. Exposes no methods
 * to update or delete entries.
 */
@Injectable()
export class ActivityService {
  constructor(private readonly activityLogs: ActivityLogsRepository) {}

  async record(
    manager: EntityManager,
    input: RecordActivityInput,
  ): Promise<void> {
    assertValidActivityAction(input.action);
    await this.activityLogs.insert(manager, input);
  }

  /** `record()` for several facts, in one statement. Without any, it does nothing. */
  async recordMany(
    manager: EntityManager,
    inputs: readonly RecordActivityInput[],
  ): Promise<void> {
    for (const { action } of inputs) {
      assertValidActivityAction(action);
    }
    if (inputs.length > 0) {
      await this.activityLogs.insertMany(manager, inputs);
    }
  }
}
