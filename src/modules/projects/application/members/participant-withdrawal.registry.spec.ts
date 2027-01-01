import { EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { ParticipantWithdrawalRegistry } from './participant-withdrawal.registry.js';

const manager = Object.create(EntityManager.prototype) as EntityManager;
const withdrawal = {
  organizationId: 'organization',
  projectId: 'project',
  userId: 'user',
  actorUserId: 'actor',
};

describe('ParticipantWithdrawalRegistry', () => {
  it('does nothing if nobody registered', async () => {
    await new ParticipantWithdrawalRegistry().run(manager, withdrawal);
  });

  it('runs every handler, one after the other, with what it received', async () => {
    const registry = new ParticipantWithdrawalRegistry();
    const steps: string[] = [];
    const first = vi.fn(async () => {
      steps.push('first starts');
      await Promise.resolve();
      steps.push('first ends');
    });
    const second = vi.fn(() => {
      steps.push('second');
      return Promise.resolve();
    });
    registry.register(first);
    registry.register(second);

    await registry.run(manager, withdrawal);

    expect(steps).toEqual(['first starts', 'first ends', 'second']);
    for (const handler of [first, second]) {
      expect(handler).toHaveBeenCalledExactlyOnceWith(manager, withdrawal);
    }
  });

  it('stops and rejects if one fails', async () => {
    const registry = new ParticipantWithdrawalRegistry();
    const error = new Error('handler failed');
    const second = vi.fn(() => Promise.resolve());
    registry.register(() => Promise.reject(error));
    registry.register(second);

    await expect(registry.run(manager, withdrawal)).rejects.toBe(error);
    expect(second).not.toHaveBeenCalled();
  });
});
