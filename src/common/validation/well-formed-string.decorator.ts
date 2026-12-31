import { buildMessage, ValidateBy } from 'class-validator';

/**
 * Rejects lone surrogates: encoding them as UTF-8 replaces them all with the
 * same character, so the text changes and different passwords become equal.
 */
export function IsWellFormedString(): PropertyDecorator {
  return ValidateBy({
    name: 'isWellFormedString',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && value.isWellFormed(),
      defaultMessage: buildMessage(
        (prefix) => `${prefix}$property must be a string of well-formed text`,
      ),
    },
  });
}
