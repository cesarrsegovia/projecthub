import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { ActivityEntry } from '../../application/activity.types.js';
import type { ActivityMetadata } from '../../domain/activity-record.js';

export class ActivityResponseDto implements ActivityEntry {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
  })
  projectId!: string | null;

  @ApiProperty({ example: 'organization.created' })
  action!: string;

  @ApiProperty({ example: 'organization' })
  resourceType!: string;

  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  resourceId!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Who did it',
  })
  actorUserId!: string | null;

  @ApiProperty({
    type: 'object',
    nullable: true,
    additionalProperties: {
      oneOf: [
        { type: 'string' },
        { type: 'number' },
        { type: 'boolean' },
        { type: 'array', items: { type: 'string' } },
      ],
    },
  })
  metadata!: ActivityMetadata | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class ActivityPageResponseDto extends PageResponseDto(
  ActivityResponseDto,
) {}
