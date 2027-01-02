import { ApiProperty } from '@nestjs/swagger';
import type { AccountDeletionPreview } from '../../application/preview-account-deletion.use-case.js';
import {
  DEPARTURE_OUTCOMES,
  type DepartureOutcome,
} from '../../domain/departure-outcome.js';

export class OrganizationDepartureResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ example: 'Acme' })
  name!: string;

  @ApiProperty({
    enum: DEPARTURE_OUTCOMES,
    description: [
      'What deleting the account does to the organization:',
      '- `LEAVE`: the user leaves it, and it goes on without them.',
      '- `BLOCKED`: the account cannot be deleted. The user is its only owner and it has other members: first they have to make someone else an owner, or archive it.',
      '- `ARCHIVE`: the user is its only member, so it is archived. Nobody will be able to restore it.',
      '- `LEAVE_WITHOUT_OWNER`: it is already archived and the user is its only owner. They leave it, and nobody will be able to restore it, even if it has other members.',
    ].join('\n'),
  })
  outcome!: DepartureOutcome;
}

export class AccountDeletionResponseDto implements AccountDeletionPreview {
  @ApiProperty({ description: 'False if any organization is `BLOCKED`' })
  canDelete!: boolean;

  @ApiProperty({
    type: [OrganizationDepartureResponseDto],
    description: 'Every one where the user is an active member',
  })
  organizations!: OrganizationDepartureResponseDto[];
}
