import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsWellFormedString } from '../../../../common/validation/index.js';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../../domain/password-policy.js';

/**
 * A password to save. The use case applies the policy, which needs the data of
 * its owner.
 */
export function NewPasswordField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      format: 'password',
      minLength: PASSWORD_MIN_LENGTH,
      maxLength: PASSWORD_MAX_LENGTH,
      example: 'cielo verde montaña rio',
    }),
    IsWellFormedString(),
  );
}
