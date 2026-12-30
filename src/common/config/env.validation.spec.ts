import '@nestjs/platform-express';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_LOG_LEVEL,
  DEFAULT_NODE_ENV,
  DEFAULT_PORT,
  EnvValidationError,
  validateEnv,
} from './env.validation.js';
import { AppConfigModule, AppConfigService } from './index.js';

describe('validateEnv', () => {
  const validDatabaseUrl =
    'postgresql://projecthub:projecthub@localhost:5433/projecthub';

  beforeAll(async () => {
    await Test.createTestingModule({}).compile();
  });

  it('accepts a valid configuration with explicit values', () => {
    const result = validateEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      LOG_LEVEL: 'warn',
      DATABASE_URL: validDatabaseUrl,
    });

    expect(result).toEqual({
      NODE_ENV: 'production',
      PORT: 4000,
      LOG_LEVEL: 'warn',
      DATABASE_URL: validDatabaseUrl,
    });
  });

  it('applies defaults for optional variables when omitted', () => {
    const result = validateEnv({
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5433/projecthub_test',
    });

    expect(result).toEqual({
      NODE_ENV: DEFAULT_NODE_ENV,
      PORT: DEFAULT_PORT,
      LOG_LEVEL: DEFAULT_LOG_LEVEL,
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5433/projecthub_test',
    });
  });

  it('trims leading and trailing whitespace from DATABASE_URL', () => {
    const withLeading = validateEnv({
      DATABASE_URL: `  ${validDatabaseUrl}`,
    });
    expect(withLeading.DATABASE_URL).toBe(validDatabaseUrl);

    const withTrailing = validateEnv({
      DATABASE_URL: `${validDatabaseUrl}  `,
    });
    expect(withTrailing.DATABASE_URL).toBe(validDatabaseUrl);

    const withBoth = validateEnv({
      DATABASE_URL: `  ${validDatabaseUrl}  `,
    });
    expect(withBoth.DATABASE_URL).toBe(validDatabaseUrl);
  });

  it('trims leading and trailing whitespace from PORT and returns it as a number', () => {
    const withLeading = validateEnv({
      DATABASE_URL: validDatabaseUrl,
      PORT: '  4000',
    });
    expect(withLeading.PORT).toBe(4000);

    const withTrailing = validateEnv({
      DATABASE_URL: validDatabaseUrl,
      PORT: '4000  ',
    });
    expect(withTrailing.PORT).toBe(4000);

    const withBoth = validateEnv({
      DATABASE_URL: validDatabaseUrl,
      PORT: '  4000  ',
    });
    expect(withBoth.PORT).toBe(4000);
  });

  it('fails naming DATABASE_URL when it is missing or blank', () => {
    expect(() => validateEnv({})).toThrow(EnvValidationError);
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL: '   ' })).toThrow(
      /DATABASE_URL is required/,
    );
  });

  it('fails naming invalid variables without leaking their values', () => {
    const secretDbValue = 'http://admin:SuperSecretDbPass99@localhost:5433/db';
    const secretPortValue = 'SecretInvalidPort42';
    const secretEnvValue = 'SecretStagingEnv';
    const secretLogValue = 'SecretLogLevel';

    let capturedError: unknown;
    try {
      validateEnv({
        NODE_ENV: secretEnvValue,
        PORT: secretPortValue,
        LOG_LEVEL: secretLogValue,
        DATABASE_URL: secretDbValue,
      });
    } catch (error: unknown) {
      capturedError = error;
    }

    expect(capturedError).toBeInstanceOf(EnvValidationError);
    const message = capturedError instanceof Error ? capturedError.message : '';

    expect(message).toContain('NODE_ENV');
    expect(message).toContain('PORT');
    expect(message).toContain('LOG_LEVEL');
    expect(message).toContain('DATABASE_URL');

    expect(message).not.toContain('SuperSecretDbPass99');
    expect(message).not.toContain(secretDbValue);
    expect(message).not.toContain(secretPortValue);
    expect(message).not.toContain(secretEnvValue);
    expect(message).not.toContain(secretLogValue);
  });

  it('rejects out-of-range or non-integer PORT values and database URLs without db name', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: validDatabaseUrl, PORT: '0' }),
    ).toThrow(/PORT/);
    expect(() =>
      validateEnv({ DATABASE_URL: validDatabaseUrl, PORT: '70000' }),
    ).toThrow(/PORT/);
    expect(() =>
      validateEnv({ DATABASE_URL: validDatabaseUrl, PORT: '3000.5' }),
    ).toThrow(/PORT/);
    expect(() =>
      validateEnv({ DATABASE_URL: 'postgresql://localhost:5433/' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('injects ConfigService into AppConfigService by type metadata', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test' as const,
              PORT: 3100,
              LOG_LEVEL: 'silent' as const,
              DATABASE_URL: validDatabaseUrl,
            }),
          ],
        }),
      ],
      providers: [AppConfigService],
    }).compile();

    const appConfig = moduleRef.get(AppConfigService);
    expect(appConfig.nodeEnv).toBe('test');
    expect(appConfig.port).toBe(3100);
    expect(appConfig.logLevel).toBe('silent');
    expect(appConfig.databaseUrl).toBe(validDatabaseUrl);
    expect(appConfig.isProduction).toBe(false);
  });

  it('prevents Nest module startup through AppConfigModule when an env variable is invalid', async () => {
    const previousEnv = { ...process.env };
    process.env['NODE_ENV'] = 'test';
    process.env['PORT'] = 'not-a-valid-port';
    process.env['DATABASE_URL'] = validDatabaseUrl;

    try {
      await expect(
        Test.createTestingModule({
          imports: [AppConfigModule],
        }).compile(),
      ).rejects.toThrow(/PORT/);
    } finally {
      process.env = previousEnv;
    }
  });
});
