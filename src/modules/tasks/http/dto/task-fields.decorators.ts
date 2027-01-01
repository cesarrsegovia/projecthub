import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import {
  CalendarDateField,
  CanBeLeftOut,
  DescriptionField,
  DisplayNameField,
} from '../../../../common/validation/index.js';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../../domain/task-attributes.js';

export const TITLE_MAX_LENGTH = 200;
export const DESCRIPTION_MAX_LENGTH = 10_000;

export function TitleField(
  options: { readonly optional?: boolean } = {},
): PropertyDecorator {
  return DisplayNameField('Write the release notes', {
    ...options,
    maxLength: TITLE_MAX_LENGTH,
  });
}

export function TaskDescriptionField(): PropertyDecorator {
  return DescriptionField('For version 2.\nIncludes the known issues.', {
    maxLength: DESCRIPTION_MAX_LENGTH,
  });
}

export function DueDateField(): PropertyDecorator {
  return CalendarDateField('2026-06-30');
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

export function AssigneeIdField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ type: String, format: 'uuid', description }),
    CanBeLeftOut(),
    IsUUID('loose'),
  );
}
