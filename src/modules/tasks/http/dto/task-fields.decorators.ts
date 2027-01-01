import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, ValidateIf } from 'class-validator';
import {
  CodePointLength,
  DisplayNameField,
  IsCalendarDate,
  IsWellFormedString,
} from '../../../../common/validation/index.js';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../../domain/task-attributes.js';

export const TITLE_MAX_LENGTH = 200;
export const DESCRIPTION_MAX_LENGTH = 10_000;

/** Can be left out, but not sent as `null`, which `@IsOptional()` accepts. */
const CanBeLeftOut = () =>
  ValidateIf((_object, value: unknown) => value !== undefined);

/** Can be left out, and `null` leaves it empty. */
const CanBeEmpty = () =>
  ValidateIf(
    (_object, value: unknown) => value !== undefined && value !== null,
  );

export function TitleField(
  options: { readonly optional?: boolean } = {},
): PropertyDecorator {
  return DisplayNameField('Write the release notes', {
    ...options,
    maxLength: TITLE_MAX_LENGTH,
  });
}

export function DescriptionField(): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      nullable: true,
      maxLength: DESCRIPTION_MAX_LENGTH,
      example: 'For version 2.\nIncludes the known issues.',
    }),
    CanBeEmpty(),
    CodePointLength(0, DESCRIPTION_MAX_LENGTH),
    IsWellFormedString(),
  );
}

export function StatusField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ enum: TASK_STATUSES, description }),
    CanBeLeftOut(),
    IsIn(TASK_STATUSES),
  );
}

export function PriorityField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ enum: TASK_PRIORITIES, description }),
    CanBeLeftOut(),
    IsIn(TASK_PRIORITIES),
  );
}

export function DueDateField(): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      format: 'date',
      nullable: true,
      example: '2026-06-30',
    }),
    CanBeEmpty(),
    IsCalendarDate(),
  );
}
