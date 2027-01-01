import { ValidateIf } from 'class-validator';

/** Can be left out, but not sent as `null`, which `@IsOptional()` accepts. */
export function CanBeLeftOut(): PropertyDecorator {
  return ValidateIf((_object, value: unknown) => value !== undefined);
}

/** Can be left out, and `null` leaves it empty. */
export function CanBeEmpty(): PropertyDecorator {
  return ValidateIf(
    (_object, value: unknown) => value !== undefined && value !== null,
  );
}
