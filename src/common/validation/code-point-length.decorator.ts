import { buildMessage, ValidateBy } from 'class-validator';

function hasNullCharacter(value: unknown): boolean {
  return typeof value === 'string' && value.includes('\0');
}

/**
 * Counts code points. `Length` ignores variation selectors, so a text with
 * thousands of them passes. It also rejects, with its own message, the null
 * character, which PostgreSQL cannot store.
 */
export function CodePointLength(min: number, max: number): PropertyDecorator {
  return ValidateBy({
    name: 'codePointLength',
    validator: {
      validate: (value: unknown) => {
        if (typeof value !== 'string' || hasNullCharacter(value)) {
          return false;
        }
        const { length } = Array.from(value);
        return length >= min && length <= max;
      },
      defaultMessage: buildMessage((prefix, args) =>
        hasNullCharacter(args?.value)
          ? `${prefix}$property must not have null characters`
          : `${prefix}$property must have between ${min} and ${max} characters`,
      ),
    },
  });
}
