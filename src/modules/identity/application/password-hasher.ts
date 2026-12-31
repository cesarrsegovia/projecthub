import {
  argon2,
  randomBytes,
  timingSafeEqual,
  type Argon2Parameters,
} from 'node:crypto';
import { promisify } from 'node:util';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { normalizePassword } from '../domain/password-policy.js';

// Changing them only affects new hashes: each one is verified with its own.
const MEMORY_KIB = 19_456;
const PASSES = 2;
const PARALLELISM = 1;
const SALT_BYTES = 16;
const TAG_BYTES = 32;

// Minimums that Argon2 itself sets.
const MIN_SALT_BYTES = 8;
const MIN_TAG_BYTES = 4;

const PHC_PATTERN =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export class InvalidPasswordHashError extends Error {
  constructor(options?: ErrorOptions) {
    super(
      'The stored password hash is not a valid Argon2id PHC string',
      options,
    );
    this.name = 'InvalidPasswordHashError';
  }
}

type StoredHash = Omit<Argon2Parameters, 'message' | 'tagLength'> & {
  readonly tag: Buffer;
};

const deriveKey = promisify(argon2);

function encodeBase64(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}

function decodeBase64(text: string, minBytes: number): Buffer {
  const bytes = Buffer.from(text, 'base64');
  // Node ignores what it cannot decode, so a damaged text would go unnoticed.
  if (bytes.length < minBytes || encodeBase64(bytes) !== text) {
    throw new InvalidPasswordHashError();
  }
  return bytes;
}

function parsePhc(phc: string): StoredHash {
  const [, memory, passes, parallelism, salt, tag] =
    PHC_PATTERN.exec(phc) ?? [];
  if (salt === undefined || tag === undefined) {
    throw new InvalidPasswordHashError();
  }
  return {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    nonce: decodeBase64(salt, MIN_SALT_BYTES),
    tag: decodeBase64(tag, MIN_TAG_BYTES),
  };
}

@Injectable()
export class PasswordHasher implements OnModuleInit {
  private dummyHash: Promise<string> | undefined;

  // Ahead of the first login, which would otherwise take twice as long.
  async onModuleInit(): Promise<void> {
    await this.getDummyHash();
  }

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const tag = await deriveKey('argon2id', {
      message: normalizePassword(password),
      nonce: salt,
      memory: MEMORY_KIB,
      passes: PASSES,
      parallelism: PARALLELISM,
      tagLength: TAG_BYTES,
    });
    return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${encodeBase64(salt)}$${encodeBase64(tag)}`;
  }

  /** Rejects if `phc` is damaged: that is not a wrong password. */
  async verify(password: string, phc: string): Promise<boolean> {
    const { tag, ...parameters } = parsePhc(phc);
    let candidate: Buffer;
    try {
      candidate = await deriveKey('argon2id', {
        ...parameters,
        message: normalizePassword(password),
        tagLength: tag.length,
      });
    } catch (error: unknown) {
      // Node checks the range of the parameters.
      throw new InvalidPasswordHashError({ cause: error });
    }
    return timingSafeEqual(candidate, tag);
  }

  /** Takes as long as `verify`, for when there is no account to check. */
  async verifyDummy(password: string): Promise<void> {
    await this.verify(password, await this.getDummyHash());
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.hash(randomBytes(SALT_BYTES).toString('hex'));
    return this.dummyHash;
  }
}
