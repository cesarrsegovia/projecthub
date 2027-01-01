import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ValidateIf } from 'class-validator';
import {
  CodePointLength,
  IsWellFormedString,
} from '../../../../common/validation/index.js';

const DESCRIPTION_MAX_LENGTH = 2000;

/** Free text, saved as it is sent, line breaks included. `null` erases it. */
export function TeamDescriptionField(): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      nullable: true,
      maxLength: DESCRIPTION_MAX_LENGTH,
      example: 'Keeps the API running',
    }),
    ValidateIf(
      (_object, value: unknown) => value !== undefined && value !== null,
    ),
    CodePointLength(0, DESCRIPTION_MAX_LENGTH),
    IsWellFormedString(),
  );
}
