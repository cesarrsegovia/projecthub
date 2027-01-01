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
      projectId: '00000000-0000-4000-8000-000000000003',
      actorUserId: '00000000-0000-4000-8000-000000000002',
      action: 'project.created' as const,
      resourceType: 'project',
      resourceId: '00000000-0000-4000-8000-000000000003',
      metadata: { source: 'api' },
    };
    await service.record(manager, validInput);
    expect(insert).toHaveBeenCalledExactlyOnceWith(manager, validInput);
  });

  it('records several at once only if every action is valid', async () => {
    const dataSource = Object.create(DataSource.prototype) as DataSource;
    const repository = new ActivityLogsRepository(dataSource);
    const insertMany = vi
      .spyOn(repository, 'insertMany')
      .mockResolvedValue(undefined);
    const service = new ActivityService(repository);
    const manager = Object.create(EntityManager.prototype) as EntityManager;
    const input = {
      organizationId: '00000000-0000-4000-8000-000000000001',
      actorUserId: null,
      action: 'project.member_removed' as const,
      resourceType: 'project',
      resourceId: '00000000-0000-4000-8000-000000000003',
    };

    await expect(
      service.recordMany(manager, [
        input,
        { ...input, action: 'invalid' as ActivityAction },
      ]),
    ).rejects.toThrow('Activity action must have the form "resource.event"');
    await service.recordMany(manager, []);
    expect(insertMany).not.toHaveBeenCalled();

    await service.recordMany(manager, [input, input]);
    expect(insertMany).toHaveBeenCalledExactlyOnceWith(manager, [input, input]);
  });
});
