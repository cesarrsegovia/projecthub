import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * A lead or contributor becomes a viewer, or a participant of any role leaves
 * the project: from now on, nothing in it can depend on them (RN-14).
 */
export interface ParticipantWithdrawal {
  readonly organizationId: string;
  readonly projectId: string;
  /** Who withdraws. */
  readonly userId: string;
  readonly actorUserId: string;
}

/**
 * Runs inside the transaction of the change, and before it: the participant
 * still has the previous role. The organization is locked as shared and the
 * project as exclusive, so it must not lock either again. Every query goes
 * through `manager`. If it rejects, nothing is saved.
 */
export type ParticipantWithdrawalHandler = (
  manager: EntityManager,
  withdrawal: ParticipantWithdrawal,
) => Promise<void>;

/**
 * Lets a module that depends on `projects` clean what it keeps of a
 * participant, without `projects` knowing it. The module registers its handler
 * once, when it starts:
 *
 *     onModuleInit(): void {
 *       this.withdrawals.register((manager, withdrawal) => ...);
 *     }
 */
@Injectable()
export class ParticipantWithdrawalRegistry {
  private readonly handlers: ParticipantWithdrawalHandler[] = [];

  register(handler: ParticipantWithdrawalHandler): void {
    this.handlers.push(handler);
  }

  /** Only for `projects`. In the order in which they were registered. */
  async run(
    manager: EntityManager,
    withdrawal: ParticipantWithdrawal,
  ): Promise<void> {
    for (const handler of this.handlers) {
      // One by one: they share the connection of the transaction.
      await handler(manager, withdrawal);
    }
  }
}
