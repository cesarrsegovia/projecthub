import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { CanBeLeftOut } from '../../../../common/validation/index.js';

export class TeamMemberDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Informative: it gives no permissions',
  })
  @CanBeLeftOut()
  @IsBoolean()
  isLead?: boolean;
}
