import { argon2 } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { InvalidPasswordHashError, PasswordHasher } from './password-hasher.js';

function createCustomPhc(options: {
  password: string;
  salt: Buffer;
  memory: number;
  passes: number;
  parallelism: number;
  tagLength: number;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(options.password.normalize('NFC'), 'utf8'),
        nonce: options.salt,
        memory: options.memory,
        passes: options.passes,
        parallelism: options.parallelism,
        tagLength: options.tagLength,
      },
      (err, key) => {
        if (err !== null) {
          reject(err);
          return;
        }
        const saltB64 = options.salt.toString('base64').replace(/=+$/, '');
        const keyB64 = key.toString('base64').replace(/=+$/, '');
        resolve(
          `$argon2id$v=19$m=${options.memory},t=${options.passes},p=${options.parallelism}$${saltB64}$${keyB64}`,
        );
      },
    );
  });
}

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('produces unpadded PHC argon2id hashes with m=19456, t=2, p=1, 16-byte salt, and 32-byte output', async () => {
    const hash1 = await hasher.hash('clave-larga-de-prueba-1');
    const hash2 = await hasher.hash('clave-larga-de-prueba-1');

    expect(hash1).not.toBe(hash2);
    expect(hash1).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );

    const [, , , , saltB64, keyB64] = hash1.split('$');
    expect(Buffer.from(saltB64 ?? '', 'base64').byteLength).toBe(16);
    expect(Buffer.from(keyB64 ?? '', 'base64').byteLength).toBe(32);

    await expect(hasher.verify('clave-larga-de-prueba-1', hash1)).resolves.toBe(
      true,
    );
    await expect(hasher.verify('clave-larga-de-prueba-2', hash1)).resolves.toBe(
      false,
    );
  });

  it('normalizes passwords to NFC without trimming before hashing and verifying', async () => {
    const nfd = '  cafe\u0301-con-leche-caliente  ';
    const nfc = '  caf\u00e9-con-leche-caliente  ';

    const phc = await hasher.hash(nfd);
    await expect(hasher.verify(nfc, phc)).resolves.toBe(true);
    await expect(hasher.verify(nfc.trim(), phc)).resolves.toBe(false);
  });

  it('verifies hashes using the parameters stored in the PHC string rather than hardcoded defaults', async () => {
    const customHash = await createCustomPhc({
      password: 'custom-params-passphrase',
      salt: Buffer.alloc(24, 0x5a),
      memory: 8_192,
      passes: 3,
      parallelism: 2,
      tagLength: 48,
    });

    await expect(
      hasher.verify('custom-params-passphrase', customHash),
    ).resolves.toBe(true);
    await expect(
      hasher.verify('wrong-params-passphrase', customHash),
    ).resolves.toBe(false);
  });

  it.each([
    '',
    'plain-text-not-a-hash',
    '$bcrypt$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=18$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=19$m=4,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=19$t=2,m=19456,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    '$argon2id$v=19$m=19456,t=2,p=1$short$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$bad',
    '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAB$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  ])(
    'throws InvalidPasswordHashError (not false) for malformed PHC hash %j without echoing the hash',
    async (invalidHash) => {
      let caught: unknown;
      try {
        await hasher.verify('any-password-here', invalidHash);
      } catch (error: unknown) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(InvalidPasswordHashError);
      if (invalidHash.length > 5) {
        expect((caught as Error).message).not.toContain(invalidHash);
      }
    },
  );
});
