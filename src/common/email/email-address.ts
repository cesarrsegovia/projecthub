import { isEmail } from 'class-validator';

export const EMAIL_MAX_LENGTH = 254;

// Without the characters that would let one address be read as several, or as
// a name and an address.
const VISIBLE_ASCII_PATTERN = /^[!-~]+$/;
const ADDRESS_SYNTAX_PATTERN = /[,;"<>]/;
const ASCII_PATTERN = /^\p{ASCII}*$/u;

/**
 * The only definition of an address that the application can write to: an
 * account with any other could never recover its password.
 */
export function isDeliverableEmail(value: unknown): boolean {
  // `isEmail` goes last: it throws if the text has a lone surrogate.
  return (
    typeof value === 'string' &&
    value.length <= EMAIL_MAX_LENGTH &&
    VISIBLE_ASCII_PATTERN.test(value) &&
    !ADDRESS_SYNTAX_PATTERN.test(value) &&
    isEmail(value)
  );
}

/**
 * The only definition of a normalized email: the limit per email must count
 * together every spelling that reaches the same account.
 *
 * Leaves any text outside ASCII as it is, for the validation to reject it:
 * `trim` and `toLowerCase` could turn it into the email of another person, as
 * they do with the Kelvin sign (U+212A) and `k`.
 */
export function normalizeEmail(email: string): string {
  return ASCII_PATTERN.test(email) ? email.trim().toLowerCase() : email;
}
