import {
  BadRequestException,
  ValidationPipe,
  type ArgumentMetadata,
  type ValidationError,
} from '@nestjs/common';
import type { ValidationFieldError } from './error-response.types.js';

/** Of arrays and objects, one inside the other, in a body. */
export const MAX_BODY_DEPTH = 20;
/** A body can have as many mistakes as values: this bounds the answer. */
export const MAX_VALIDATION_DETAILS = 50;

export class ValidationException extends BadRequestException {
  readonly details: ValidationFieldError[];

  constructor(details: ValidationFieldError[]) {
    super({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      details,
    });
    this.details = details;
  }
}

/** Stops as soon as there are `MAX_VALIDATION_DETAILS`. */
export function formatValidationErrors(
  errors: ValidationError[],
  parentPath = '',
  formatted: ValidationFieldError[] = [],
): ValidationFieldError[] {
  for (const error of errors) {
    if (formatted.length >= MAX_VALIDATION_DETAILS) {
      break;
    }
    const fieldPath =
      parentPath.length > 0
        ? `${parentPath}.${error.property}`
        : error.property;

    if (error.constraints !== undefined) {
      const constraints = Object.values(error.constraints).filter(
        (msg) => msg.length > 0,
      );
      if (constraints.length > 0) {
        formatted.push({
          field: fieldPath,
          constraints,
        });
      }
    }

    if (error.children !== undefined && error.children.length > 0) {
      formatValidationErrors(error.children, fieldPath, formatted);
    }
  }

  return formatted;
}

// Without recursion: the body decides how deep it is.
function isDeeperThan(value: unknown, maxDepth: number): boolean {
  const pending = [{ value, depth: 1 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (typeof next.value !== 'object' || next.value === null) {
      continue;
    }
    if (next.depth > maxDepth) {
      return true;
    }
    for (const child of Object.values(next.value)) {
      pending.push({ value: child, depth: next.depth + 1 });
    }
  }
  return false;
}

// `class-transformer` is recursive: a very deep body would exhaust the stack.
class BoundedValidationPipe extends ValidationPipe {
  override async transform(
    value: unknown,
    metadata: ArgumentMetadata,
  ): Promise<unknown> {
    if (metadata.type === 'body' && isDeeperThan(value, MAX_BODY_DEPTH)) {
      throw new ValidationException([
        {
          field: 'body',
          constraints: [
            `body must not have more than ${MAX_BODY_DEPTH} nested levels`,
          ],
        },
      ]);
    }
    return super.transform(value, metadata);
  }
}

export function createValidationPipe(): ValidationPipe {
  return new BoundedValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    stopAtFirstError: false,
    validationError: {
      target: false,
      value: false,
    },
    exceptionFactory: (errors: ValidationError[]) =>
      new ValidationException(formatValidationErrors(errors)),
  });
}
