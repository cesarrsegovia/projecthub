import { COMMON_PASSWORDS } from './common-passwords.js';

export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;
// In UTF-16 units. A character takes up to 6 when it arrives decomposed, so no
// valid password is longer.
const MAX_LENGTH_TO_NORMALIZE = PASSWORD_MAX_LENGTH * 8;
const MAX_REPEATED_BLOCK_LENGTH = 4;
const MIN_PERSONAL_WORD_LENGTH = 3;
const MIN_UNRELATED_LENGTH = 8;
const PRODUCT_NAME = 'projecthub';

export function lengthViolation(field = 'password'): string {
  return `${field} must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters`;
}

export function commonViolation(field = 'password'): string {
  return `${field} is too common or predictable`;
}

export function repeatedBlockViolation(field = 'password'): string {
  return `${field} must not repeat a block of up to 4 characters`;
}

export function personalDataViolation(field = 'password'): string {
  return `${field} must have at least 8 characters besides personal data and projecthub`;
}

export interface PasswordOwner {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
}

/**
 * Never trims: the spaces are part of the password. Leaves a huge text as it
 * is, because normalizing it can block the process for seconds. The policy
 * rejects it anyway, and it does not match the hash of any valid password.
 */
export function normalizePassword(password: string): string {
  return password.length > MAX_LENGTH_TO_NORMALIZE
    ? password
    : password.normalize('NFC');
}

// By code point: `length` would count twice an emoji, among others.
function toCharacters(text: string): string[] {
  return Array.from(text);
}

function toComparable(text: string): string {
  return text.normalize('NFC').toLowerCase();
}

// Also when the last repetition is incomplete, as in `abcabcab`.
function repeatsShortBlock(characters: readonly string[]): boolean {
  for (let size = 1; size <= MAX_REPEATED_BLOCK_LENGTH; size += 1) {
    if (characters.every((char, at) => char === characters[at % size])) {
      return true;
    }
  }
  return false;
}

function listRelatedWords(owner: PasswordOwner): string[] {
  const localPart = owner.email.slice(0, owner.email.lastIndexOf('@'));
  const personalWords = [localPart, owner.firstName, owner.lastName]
    .map((word) => toComparable(word.trim()))
    .filter((word) => toCharacters(word).length >= MIN_PERSONAL_WORD_LENGTH);
  return [PRODUCT_NAME, ...personalWords];
}

// Marks instead of removing: words may overlap (`ana` in `ana.garcia`), and the
// result must not depend on their order.
function countUnrelatedCharacters(
  password: string,
  words: readonly string[],
): number {
  const related = new Set<number>();
  for (const word of words) {
    let start = password.indexOf(word);
    while (start !== -1) {
      for (let at = start; at < start + word.length; at += 1) {
        related.add(at);
      }
      start = password.indexOf(word, start + 1);
    }
  }

  let count = 0;
  let position = 0;
  for (const character of password) {
    if (!related.has(position)) {
      count += 1;
    }
    position += character.length;
  }
  return count;
}

/** The reasons to reject a password, which never quote it. Empty if valid. */
export function findPasswordViolations(
  password: string,
  owner: PasswordOwner,
  field = 'password',
): string[] {
  const { length } = toCharacters(normalizePassword(password));
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
    return [lengthViolation(field)];
  }

  const comparable = toComparable(password);
  const violations: string[] = [];
  if (COMMON_PASSWORDS.has(comparable)) {
    violations.push(commonViolation(field));
  }
  if (repeatsShortBlock(toCharacters(comparable))) {
    violations.push(repeatedBlockViolation(field));
  }
  if (
    countUnrelatedCharacters(comparable, listRelatedWords(owner)) <
    MIN_UNRELATED_LENGTH
  ) {
    violations.push(personalDataViolation(field));
  }
  return violations;
}
