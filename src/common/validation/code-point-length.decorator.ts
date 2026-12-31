import { buildMessage, ValidateBy } from 'class-validator';

/**
 * Counts code points. `Length` ignores variation selectors, so a text with
 * thousands of them passes. It also rejects the null character, which
 * PostgreSQL cannot store.
 */
export function CodePointLength(min: number, max: number): PropertyDecorator {
  return ValidateBy({
    name: 'codePointLength',
    validator: {
      validate: (value: unknown) => {
        if (typeof value !== 'string' || value.includes('\0')) {
          return false;
        }
        const { length } = Array.from(value);
        return length >= min && length <= max;
      },
      defaultMessage: buildMessage(
        (prefix) =>
          `${prefix}$property must have between ${min} and ${max} characters`,
      ),
    },
  });
}
