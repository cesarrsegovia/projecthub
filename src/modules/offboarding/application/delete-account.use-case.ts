import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthenticatedUser } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { normalizeEmail } from '../../../common/email/index.js';
import {
  AccountAnonymizationService,
  createAnonymousEmail,
  CurrentPasswordService,
  type VerifiedAccount,
} from '../../identity/index.js';
import {
  InviteeAnonymizationService,
  OrganizationArchivingService,
  UserOrganizationsService,
} from '../../organizations/index.js';
import { canDeleteAccount } from '../domain/departure-outcome.js';
import {
  AccountDeparturesService,
  type OrganizationDeparture,
} from './account-departures.service.js';
import { MemberOffboardingService } from './member-offboarding.service.js';

export interface DeleteAccountInput extends AuthenticatedUser {
  readonly currentPassword: string;
}

const MAX_ATTEMPTS = 3;

/** Only to roll back: another organization has to be locked from the start. */
class UnlockedOrganizationError extends Error {
  constructor() {
    super('An organization of the account is not locked');
    this.name = 'UnlockedOrganizationError';
  }
}

@Injectable()
export class DeleteAccountUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly currentPassword: CurrentPasswordService,
    private readonly organizations: UserOrganizationsService,
    private readonly departures: AccountDeparturesService,
    private readonly offboarding: MemberOffboardingService,
    private readonly archiving: OrganizationArchivingService,
    private readonly invitee: InviteeAnonymizationService,
    private readonly anonymization: AccountAnonymizationService,
  ) {}

  async execute(input: DeleteAccountInput): Promise<void> {
    const account = await this.currentPassword.verify(
      input,
      input.currentPassword,
    );
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        await this.transactions.run((manager) => this.delete(manager, account));
        return;
      } catch (error: unknown) {
        if (!(error instanceof UnlockedOrganizationError)) {
          throw error;
        }
      }
    }
    throw new ConflictException({
      code: 'ACCOUNT_DELETION_CONFLICT',
      message: 'The organizations of the account are changing: try again',
    });
  }

  private async delete(
    manager: EntityManager,
    account: VerifiedAccount,
  ): Promise<void> {
    const organizationIds = await this.lock(manager, account);
    const departures = await this.departures.list(account.id, manager);
    if (!canDeleteAccount(departures)) {
      throw new ConflictException({
        code: 'ACCOUNT_DELETION_BLOCKED',
        message: 'The user is the only owner of an organization with members',
      });
    }

    for (const departure of departures) {
      await this.leave(manager, account.id, departure);
    }
    const anonymousEmail = createAnonymousEmail();
    await this.invitee.anonymize(manager, {
      organizationIds,
      email: normalizeEmail(account.email),
      anonymousEmail,
    });
    await this.anonymization.anonymize(manager, account.id, anonymousEmail);
  }

  /**
   * Locks every organization with data of the user, and then the user: always
   * in that order (ADR-0006). From here on, nobody can add them to another one:
   * whoever saves a membership locks the user too. Returns the organizations.
   */
  private async lock(
    manager: EntityManager,
    account: VerifiedAccount,
  ): Promise<string[]> {
    const organizationIds = await this.findOrganizationIds(manager, account);
    await this.organizations.lockAll(manager, organizationIds);
    await this.currentPassword.lock(manager, account);

    // One may have been added while waiting. Locking it now would break the
    // order, so everything starts again.
    const locked = new Set(organizationIds);
    const current = await this.findOrganizationIds(manager, account);
    if (current.some((id) => !locked.has(id))) {
      throw new UnlockedOrganizationError();
    }
    return organizationIds;
  }

  private findOrganizationIds(
    manager: EntityManager,
    { id, email }: VerifiedAccount,
  ): Promise<string[]> {
    return this.organizations.findIdsWithData(
      manager,
      id,
      normalizeEmail(email),
    );
  }

  private async leave(
    manager: EntityManager,
    userId: string,
    { id: organizationId, role, outcome }: OrganizationDeparture,
  ): Promise<void> {
    await this.offboarding.offboard(manager, {
      organizationId,
      userId,
      role,
      actorUserId: userId,
      reason: 'account_deleted',
    });
    if (outcome === 'ARCHIVE') {
      await this.archiving.archive(manager, {
        organizationId,
        actorUserId: userId,
        reason: 'last_member_left',
      });
    }
  }
}
