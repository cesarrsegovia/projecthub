import {
  BadRequestException,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import type { ValidationFieldError } from './error-response.types.js';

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

export function formatValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): ValidationFieldError[] {
  const formatted: ValidationFieldError[] = [];

  for (const error of errors) {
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
      formatted.push(...formatValidationErrors(error.children, fieldPath));
    }
  }

  return formatted;
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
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
