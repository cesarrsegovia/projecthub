import { createHash, randomBytes } from 'node:crypto';

const SECRET_TOKEN_BYTES = 32;
const SECRET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** For sessions, password resets and invitations. The database only keeps its hash. */
export function generateSecretToken(): string {
  return randomBytes(SECRET_TOKEN_BYTES).toString('base64url');
}

export function hashSecretToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isSecretToken(value: string): boolean {
  return SECRET_TOKEN_PATTERN.test(value);
}
