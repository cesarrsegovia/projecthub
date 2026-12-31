import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { buildMessage, ValidateBy } from 'class-validator';
import {
  EMAIL_MAX_LENGTH,
  isDeliverableEmail,
  normalizeEmail,
} from '../../../../common/email/index.js';

/** Validates an email, only with visible ASCII, and leaves it normalized. */
export function EmailField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      format: 'email',
      maxLength: EMAIL_MAX_LENGTH,
      example: 'ana.garcia@example.com',
    }),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? normalizeEmail(value) : value,
    ),
    ValidateBy({
      name: 'isDeliverableEmail',
      validator: {
        validate: isDeliverableEmail,
        defaultMessage: buildMessage(
          (prefix) =>
            `${prefix}$property must be an email of up to ${EMAIL_MAX_LENGTH} visible ASCII characters`,
        ),
      },
    }),
  );
}
