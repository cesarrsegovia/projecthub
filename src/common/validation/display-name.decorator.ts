import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Matches, ValidateIf } from 'class-validator';
import { CodePointLength } from './code-point-length.decorator.js';
import { IsPlainText } from './plain-text.decorator.js';
import { IsWellFormedString } from './well-formed-string.decorator.js';

const DEFAULT_MAX_LENGTH = 100;
// Unicode counts as letters some fillers that are not visible, like U+3164.
const VISIBLE_LETTER_OR_NUMBER_PATTERN =
  /(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}]/u;

interface DisplayNameFieldOptions {
  readonly optional?: boolean;
  /** In code points. 100 by default. */
  readonly maxLength?: number;
}

/**
 * Validates a visible name (such as a person's or an organization's) and leaves
 * it trimmed. An optional one can be left out, but not sent as `null`, which
 * `@IsOptional()` would accept.
 */
export function DisplayNameField(
  example: string,
  {
    optional = false,
    maxLength = DEFAULT_MAX_LENGTH,
  }: DisplayNameFieldOptions = {},
): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      minLength: 1,
      maxLength,
      example,
      required: !optional,
    }),
    ...(optional
      ? [ValidateIf((_object, value: unknown) => value !== undefined)]
      : []),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    CodePointLength(1, maxLength),
    IsWellFormedString(),
    IsPlainText(),
    Matches(VISIBLE_LETTER_OR_NUMBER_PATTERN, {
      message: '$property must have at least one letter or number',
    }),
  );
}
