import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CodePointLength } from './code-point-length.decorator.js';
import { CanBeEmpty } from './optional.decorators.js';
import { IsWellFormedString } from './well-formed-string.decorator.js';

/** Free text, saved as it is sent, line breaks included. `null` erases it. */
export function DescriptionField(
  example: string,
  { maxLength }: { readonly maxLength: number },
): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ type: String, nullable: true, maxLength, example }),
    CanBeEmpty(),
    CodePointLength(0, maxLength),
    IsWellFormedString(),
  );
}
