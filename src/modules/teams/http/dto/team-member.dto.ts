import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, ValidateIf } from 'class-validator';

export class TeamMemberDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Informative: it gives no permissions',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  isLead?: boolean;
}
