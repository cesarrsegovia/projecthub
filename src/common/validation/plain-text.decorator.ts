import { buildMessage, ValidateBy } from 'class-validator';

// Control characters, line and paragraph separators, and the marks that change
// the direction of the text. Not the joiners that emojis and some scripts need.
const FORBIDDEN_PATTERN = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

/**
 * One line that is shown as it is written: it cannot break a line, nor reorder
 * the text around it to pass for another one.
 */
export function IsPlainText(): PropertyDecorator {
  return ValidateBy({
    name: 'isPlainText',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && !FORBIDDEN_PATTERN.test(value),
      defaultMessage: buildMessage(
        (prefix) =>
          `${prefix}$property must not have control characters, line breaks or text direction marks`,
      ),
    },
  });
}
