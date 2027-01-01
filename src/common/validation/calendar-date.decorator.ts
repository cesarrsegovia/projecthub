import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { buildMessage, ValidateBy } from 'class-validator';
import { CanBeEmpty } from './optional.decorators.js';

function isCalendarDate(value: unknown): boolean {
  // PostgreSQL has no year 0.
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith('0000')
  ) {
    return false;
  }
  // In UTC, so that the time zone of the server does not matter. JavaScript
  // turns February 30 into March.
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** `YYYY-MM-DD`, a day that exists. It stays as a text. */
export function IsCalendarDate(): PropertyDecorator {
  return ValidateBy({
    name: 'isCalendarDate',
    validator: {
      validate: isCalendarDate,
      defaultMessage: buildMessage(
        (prefix) =>
          `${prefix}$property must be an existing date with the form YYYY-MM-DD`,
      ),
    },
  });
}

/** An optional calendar date. `null` erases it. */
export function CalendarDateField(example: string): PropertyDecorator {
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
