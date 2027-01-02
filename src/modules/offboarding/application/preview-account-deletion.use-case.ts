import { Injectable } from '@nestjs/common';
import {
  canDeleteAccount,
  type DepartureOutcome,
} from '../domain/departure-outcome.js';
import { AccountDeparturesService } from './account-departures.service.js';

export interface AccountDeletionPreview {
  readonly canDelete: boolean;
  readonly organizations: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly outcome: DepartureOutcome;
  }>;
}

@Injectable()
export class PreviewAccountDeletionUseCase {
  constructor(private readonly departures: AccountDeparturesService) {}

  async execute(userId: string): Promise<AccountDeletionPreview> {
    const departures = await this.departures.list(userId);
    return {
      canDelete: canDeleteAccount(departures),
      organizations: departures.map(({ id, name, outcome }) => ({
        id,
        name,
        outcome,
      })),
    };
  }
}
