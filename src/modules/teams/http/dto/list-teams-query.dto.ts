import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PageQueryDto } from '../../../../common/pagination/index.js';
import { CanBeLeftOut } from '../../../../common/validation/index.js';

const BOOLEAN_TEXTS = ['true', 'false'] as const;

export class ListTeamsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    enum: BOOLEAN_TEXTS,
    default: 'false',
    description: '`true` lists only the archived teams',
  })
  @CanBeLeftOut()
  @IsIn(BOOLEAN_TEXTS)
  archived?: (typeof BOOLEAN_TEXTS)[number];
}
