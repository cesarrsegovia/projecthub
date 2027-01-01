import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, ValidateIf } from 'class-validator';
import {
  CodePointLength,
  IsCalendarDate,
  IsWellFormedString,
} from '../../../../common/validation/index.js';
import {
  PROJECT_STATUSES,
  PROJECT_VISIBILITIES,
} from '../../domain/project-attributes.js';

export const DESCRIPTION_MAX_LENGTH = 5000;

/** Can be left out, but not sent as `null`, which `@IsOptional()` accepts. */
const CanBeLeftOut = () =>
  ValidateIf((_object, value: unknown) => value !== undefined);

/** Can be left out, and `null` leaves it empty. */
const CanBeEmpty = () =>
  ValidateIf(
    (_object, value: unknown) => value !== undefined && value !== null,
  );

export function DescriptionField(): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      nullable: true,
      maxLength: DESCRIPTION_MAX_LENGTH,
      example: 'New public website.\nIncludes the blog.',
    }),
    CanBeEmpty(),
    CodePointLength(0, DESCRIPTION_MAX_LENGTH),
    IsWellFormedString(),
  );
}

export function DateField(example: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      format: 'date',
      nullable: true,
      example,
    }),
    CanBeEmpty(),
    IsCalendarDate(),
  );
}

export function VisibilityField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ enum: PROJECT_VISIBILITIES, description }),
    CanBeLeftOut(),
    IsIn(PROJECT_VISIBILITIES),
  );
}

export function StatusField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ enum: PROJECT_STATUSES, description }),
    CanBeLeftOut(),
    IsIn(PROJECT_STATUSES),
  );
}
