import { DataSource, EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { ActivityAction } from '../domain/activity-record.js';
import { ActivityLogsRepository } from '../persistence/activity-logs.repository.js';
import { ActivityService } from './activity.service.js';

describe('ActivityService', () => {
  it('validates action before delegating to the repository', async () => {
    const dataSource = Object.create(DataSource.prototype) as DataSource;
    const repository = new ActivityLogsRepository(dataSource);
    const insert = vi.spyOn(repository, 'insert').mockResolvedValue(undefined);
    const service = new ActivityService(repository);

    const manager = Object.create(EntityManager.prototype) as EntityManager;
    await expect(
      service.record(manager, {
        organizationId: '00000000-0000-4000-8000-000000000001',
        actorUserId: null,
        action: 'invalid' as ActivityAction,
        resourceType: 'organization',
        resourceId: '00000000-0000-4000-8000-000000000001',
      }),
    ).rejects.toThrow('Activity action must have the form "resource.event"');
    expect(insert).not.toHaveBeenCalled();

    const validInput = {
      organizationId: '00000000-0000-4000-8000-000000000001',
      actorUserId: '00000000-0000-4000-8000-000000000002',
      action: 'organization.created' as const,
      resourceType: 'organization',
      resourceId: '00000000-0000-4000-8000-000000000001',
      metadata: { source: 'api' },
    };
    await service.record(manager, validInput);
    expect(insert).toHaveBeenCalledExactlyOnceWith(manager, validInput);
  });
});
