import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { buildMessage, ValidateBy } from 'class-validator';
import { isTimeZone } from '../../domain/time-zone.js';

export const DEFAULT_TIME_ZONE = 'UTC';

/** The time zone that decides which day is today. Initialize it. */
export function TimeZoneField(): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      default: DEFAULT_TIME_ZONE,
      example: 'America/Argentina/Buenos_Aires',
      description:
        'The IANA name of the time zone that decides which day is today. Offsets like `+03:00` are not accepted',
    }),
    ValidateBy({
      name: 'isTimeZone',
      validator: {
        validate: isTimeZone,
        defaultMessage: buildMessage(
          (prefix) =>
            `${prefix}$property must be the name of an IANA time zone`,
        ),
      },
    }),
  );
}
