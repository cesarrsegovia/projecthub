import '@nestjs/platform-express';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_URL,
  DEFAULT_LOG_LEVEL,
  DEFAULT_MAIL_FROM,
  DEFAULT_NODE_ENV,
  DEFAULT_PORT,
  DEFAULT_SMTP_URL,
  DEFAULT_TRUST_PROXY_HOPS,
  EnvValidationError,
  validateDatabaseUrl,
  validateEnv,
} from './env.validation.js';
import { AppConfigModule, AppConfigService } from './index.js';

describe('validateEnv', () => {
  const validDatabaseUrl =
    'postgresql://projecthub:projecthub@localhost:5433/projecthub';

  beforeAll(async () => {
    await Test.createTestingModule({}).compile();
  });

  it('accepts a valid configuration with explicit values in production', () => {
    const result = validateEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      LOG_LEVEL: 'warn',
      DATABASE_URL: validDatabaseUrl,
      APP_URL: 'https://app.projecthub.example',
      SMTP_URL: 'smtps://mailer:secret@smtp.projecthub.example:465',
      MAIL_FROM: 'alerts@projecthub.example',
      TRUST_PROXY_HOPS: '2',
    });

    expect(result).toEqual({
      NODE_ENV: 'production',
      PORT: 4000,
      LOG_LEVEL: 'warn',
      DATABASE_URL: validDatabaseUrl,
      APP_URL: 'https://app.projecthub.example',
      SMTP_URL: 'smtps://mailer:secret@smtp.projecthub.example:465',
      MAIL_FROM: 'alerts@projecthub.example',
      TRUST_PROXY_HOPS: 2,
    });
  });

  it('applies defaults for optional variables outside production when omitted', () => {
    const result = validateEnv({
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5433/projecthub_test',
    });

    expect(result).toEqual({
      NODE_ENV: DEFAULT_NODE_ENV,
      PORT: DEFAULT_PORT,
      LOG_LEVEL: DEFAULT_LOG_LEVEL,
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5433/projecthub_test',
      APP_URL: DEFAULT_APP_URL,
      SMTP_URL: DEFAULT_SMTP_URL,
      MAIL_FROM: DEFAULT_MAIL_FROM,
      TRUST_PROXY_HOPS: DEFAULT_TRUST_PROXY_HOPS,
    });
  });

  it('trims leading and trailing whitespace from DATABASE_URL and preserves pre-T07 URL parsing with spaces', () => {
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

    const withInternalSpace = `${validDatabaseUrl}?application_name=project hub`;
    expect(
      validateEnv({
        DATABASE_URL: withInternalSpace,
      }).DATABASE_URL,
    ).toBe(withInternalSpace);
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

  it('fails naming invalid variables without leaking their values, including SMTP_URL', () => {
    const secretDbValue = 'http://admin:SuperSecretDbPass99@localhost:5433/db';
    const secretPortValue = 'SecretInvalidPort42';
    const secretEnvValue = 'SecretStagingEnv';
    const secretLogValue = 'SecretLogLevel';
    const secretAppUrlValue =
      'https://app-user:SuperSecretAppPass77@app.example.com/secret-path';
    const secretSmtpValue =
      'http://smtp-admin:SuperSecretSmtpPass88@mail.example.com:587';
    const secretMailFromValue = 'SecretInvalidSenderAddress55';
    const secretHopsValue = 'SecretProxyHops99';

    let capturedError: unknown;
    try {
      validateEnv({
        NODE_ENV: secretEnvValue,
        PORT: secretPortValue,
        LOG_LEVEL: secretLogValue,
        DATABASE_URL: secretDbValue,
        APP_URL: secretAppUrlValue,
        SMTP_URL: secretSmtpValue,
        MAIL_FROM: secretMailFromValue,
        TRUST_PROXY_HOPS: secretHopsValue,
      });
    } catch (error: unknown) {
      capturedError = error;
    }

    expect(capturedError).toBeInstanceOf(EnvValidationError);
    const validationError = capturedError as EnvValidationError;
    const combinedOutput = `${validationError.message}\n${validationError.issues.join('\n')}`;

    expect(combinedOutput).toContain('NODE_ENV');
    expect(combinedOutput).toContain('PORT');
    expect(combinedOutput).toContain('LOG_LEVEL');
    expect(combinedOutput).toContain('DATABASE_URL');
    expect(combinedOutput).toContain('APP_URL');
    expect(combinedOutput).toContain('SMTP_URL');
    expect(combinedOutput).toContain('MAIL_FROM');
    expect(combinedOutput).toContain('TRUST_PROXY_HOPS');

    expect(combinedOutput).not.toContain('SuperSecretDbPass99');
    expect(combinedOutput).not.toContain(secretDbValue);
    expect(combinedOutput).not.toContain(secretPortValue);
    expect(combinedOutput).not.toContain(secretEnvValue);
    expect(combinedOutput).not.toContain(secretLogValue);
    expect(combinedOutput).not.toContain('SuperSecretAppPass77');
    expect(combinedOutput).not.toContain(secretAppUrlValue);
    expect(combinedOutput).not.toContain('SuperSecretSmtpPass88');
    expect(combinedOutput).not.toContain(secretSmtpValue);
    expect(combinedOutput).not.toContain(secretMailFromValue);
    expect(combinedOutput).not.toContain(secretHopsValue);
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

  describe('APP_URL', () => {
    it('normalizes valid origins with URL.origin, accepts a trailing slash and uppercase scheme or host, and trims whitespace', () => {
      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          APP_URL: '  HTTPS://App.ProjectHub.Example:443/  ',
        }).APP_URL,
      ).toBe('https://app.projecthub.example');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          APP_URL: 'https://a.example/',
        }).APP_URL,
      ).toBe('https://a.example');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          APP_URL: 'HTTPS://A.EXAMPLE',
        }).APP_URL,
      ).toBe('https://a.example');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          APP_URL: 'HTTP://LOCALHOST:5173',
        }).APP_URL,
      ).toBe('http://localhost:5173');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          APP_URL: 'HTTP://LOCALHOST:5173/',
        }).APP_URL,
      ).toBe('http://localhost:5173');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          APP_URL: 'http://app.projecthub.example:80',
        }).APP_URL,
      ).toBe('http://app.projecthub.example');
    });

    it('rejects non-http(s) schemes, paths (including dot segments), missing slashes, wildcards, queries, fragments, credentials, and blank strings', () => {
      const invalidOrigins = [
        '',
        '   ',
        'not-a-url',
        'ftp://app.projecthub.example',
        'ws://app.projecthub.example',
        'https:a.example',
        'http:localhost:5173',
        'https:/a.example',
        'https://*.a.example',
        'https://%2a.a.example',
        'https://a.*.example',
        'https://app.projecthub.example/login',
        'https://app.projecthub.example//',
        'https://a.example/x/..',
        'https://a.example/x/../',
        'https://a.example/.',
        'https://a.example/%2e',
        'https://a.example/%2E',
        'https://app.projecthub.example?next=1',
        'https://app.projecthub.example?',
        'https://app.projecthub.example/?',
        'https://app.projecthub.example#section',
        'https://app.projecthub.example#',
        'https://app.projecthub.example/#',
        'https://user:pass@app.projecthub.example',
        'https://user@app.projecthub.example',
        'https://:pass@app.projecthub.example',
        'https://@app.projecthub.example',
        'http://localhost:0',
      ];

      for (const invalid of invalidOrigins) {
        expect(
          () =>
            validateEnv({
              DATABASE_URL: validDatabaseUrl,
              APP_URL: invalid,
            }),
          `Expected APP_URL=${JSON.stringify(invalid)} to fail`,
        ).toThrow(/APP_URL/);
      }
    });

    it('is required in production and requires https except on localhost', () => {
      const baseProd = {
        NODE_ENV: 'production',
        DATABASE_URL: validDatabaseUrl,
        SMTP_URL: 'smtps://smtp.projecthub.example:465',
        MAIL_FROM: 'no-reply@projecthub.example',
      };

      expect(() => validateEnv(baseProd)).toThrow(/APP_URL/);
      expect(() => validateEnv({ ...baseProd, APP_URL: '   ' })).toThrow(
        /APP_URL/,
      );
      expect(() =>
        validateEnv({ ...baseProd, APP_URL: 'http://app.projecthub.example' }),
      ).toThrow(/APP_URL/);
      expect(() =>
        validateEnv({ ...baseProd, APP_URL: 'http://127.0.0.1:5173' }),
      ).toThrow(/APP_URL/);
      expect(() =>
        validateEnv({ ...baseProd, APP_URL: 'http://projecthub.localhost' }),
      ).toThrow(/APP_URL/);

      expect(
        validateEnv({ ...baseProd, APP_URL: 'http://localhost:5173' }).APP_URL,
      ).toBe('http://localhost:5173');
      expect(
        validateEnv({ ...baseProd, APP_URL: 'http://LOCALHOST' }).APP_URL,
      ).toBe('http://localhost');
      expect(
        validateEnv({
          ...baseProd,
          APP_URL: 'https://app.projecthub.example',
        }).APP_URL,
      ).toBe('https://app.projecthub.example');
    });
  });

  describe('SMTP_URL', () => {
    it('accepts smtp: and smtps: URLs with a host, optional trailing slash, encoded credentials, and trims whitespace', () => {
      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          SMTP_URL: '  smtp://127.0.0.1:1025  ',
        }).SMTP_URL,
      ).toBe('smtp://127.0.0.1:1025');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          SMTP_URL: 'smtp://localhost:1025/',
        }).SMTP_URL,
      ).toBe('smtp://localhost:1025/');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          SMTP_URL: 'smtps://user:pass@mail.projecthub.example:465',
        }).SMTP_URL,
      ).toBe('smtps://user:pass@mail.projecthub.example:465');

      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          SMTP_URL: 'smtp://user:12%2F34@mail.projecthub.example:587/',
        }).SMTP_URL,
      ).toBe('smtp://user:12%2F34@mail.projecthub.example:587/');
    });

    it('rejects missing hosts, other protocols, paths, queries, fragments, invalid URLs, and never leaks SMTP_URL', () => {
      const invalidUrls = [
        '',
        '   ',
        'not-a-url-SecretSmtpToken1',
        'http://user:SecretSmtpToken2@localhost:1025',
        'https://mail.projecthub.example',
        'smtp://',
        'smtp:///path',
        'smtp:localhost:1025',
        'smtp://:1025',
        'smtp://localhost:0',
        'smtp://user:SecretSmtpToken4@localhost:0',
        'smtp://localhost:1025\r\nInjected',
        'smtp://user:12/34@host',
        'smtp://user:SecretSmtpToken3/34@host',
        'smtp://localhost:1025/path',
        'smtp://localhost:1025//',
        'smtp://localhost:1025/x/..',
        'smtp://localhost:1025/.',
        'smtp://localhost:1025/%2e',
        'smtp://localhost:1025?pool=true',
        'smtp://localhost:1025?',
        'smtp://localhost:1025/?pool=true',
        'smtp://localhost:1025#frag',
        'smtp://localhost:1025#',
        'smtp://localhost:1025/#frag',
      ];

      for (const invalid of invalidUrls) {
        let caught: unknown;
        try {
          validateEnv({
            DATABASE_URL: validDatabaseUrl,
            SMTP_URL: invalid,
          });
        } catch (error: unknown) {
          caught = error;
        }
        expect(
          caught,
          `Expected SMTP_URL=${JSON.stringify(invalid)} to fail`,
        ).toBeInstanceOf(EnvValidationError);
        const message = caught instanceof Error ? caught.message : '';
        expect(message).toContain('SMTP_URL');
        if (invalid.trim().length > 0) {
          expect(message).not.toContain(invalid.trim());
        }
        expect(message).not.toContain('SecretSmtpToken');
      }
    });

    it('is required in production', () => {
      const baseProd = {
        NODE_ENV: 'production',
        DATABASE_URL: validDatabaseUrl,
        APP_URL: 'https://app.projecthub.example',
        MAIL_FROM: 'no-reply@projecthub.example',
      };

      expect(() => validateEnv(baseProd)).toThrow(/SMTP_URL/);
      expect(() => validateEnv({ ...baseProd, SMTP_URL: '   ' })).toThrow(
        /SMTP_URL/,
      );
    });
  });

  describe('MAIL_FROM', () => {
    it('accepts a single valid email address and trims surrounding whitespace', () => {
      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          MAIL_FROM: '  notifications@projecthub.example  ',
        }).MAIL_FROM,
      ).toBe('notifications@projecthub.example');
    });

    it('rejects invalid addresses, display names, multiple addresses, and header injection', () => {
      const invalidEmails = [
        '',
        '   ',
        'plain-text',
        '@projecthub.example',
        'no-reply@',
        'no-reply@localhost',
        'ProjectHub <no-reply@projecthub.example>',
        'a@projecthub.example, b@projecthub.example',
        'no-reply@projecthub.example\r\nBcc:evil@example.com',
        '"foo\r\nbar"@projecthub.example',
        // `Mailer` could not send from these either.
        'ñandú@projecthub.example',
        'no-reply@ñandú.example',
        `${'a'.repeat(64)}@${`${'b'.repeat(60)}.`.repeat(3)}cc.test`,
      ];

      for (const invalid of invalidEmails) {
        expect(
          () =>
            validateEnv({
              DATABASE_URL: validDatabaseUrl,
              MAIL_FROM: invalid,
            }),
          `Expected MAIL_FROM=${JSON.stringify(invalid)} to fail`,
        ).toThrow(/MAIL_FROM/);
      }
    });

    it('is required in production', () => {
      const baseProd = {
        NODE_ENV: 'production',
        DATABASE_URL: validDatabaseUrl,
        APP_URL: 'https://app.projecthub.example',
        SMTP_URL: 'smtps://smtp.projecthub.example:465',
      };

      expect(() => validateEnv(baseProd)).toThrow(/MAIL_FROM/);
      expect(() => validateEnv({ ...baseProd, MAIL_FROM: '   ' })).toThrow(
        /MAIL_FROM/,
      );
    });
  });

  describe('TRUST_PROXY_HOPS', () => {
    it('defaults to 0 in development, test, and production', () => {
      expect(
        validateEnv({ DATABASE_URL: validDatabaseUrl }).TRUST_PROXY_HOPS,
      ).toBe(0);

      expect(
        validateEnv({
          NODE_ENV: 'production',
          DATABASE_URL: validDatabaseUrl,
          APP_URL: 'https://app.projecthub.example',
          SMTP_URL: 'smtps://smtp.projecthub.example:465',
          MAIL_FROM: 'no-reply@projecthub.example',
        }).TRUST_PROXY_HOPS,
      ).toBe(0);
    });

    it('accepts integers from 0 to 10 with whitespace and rejects values outside range or non-integers', () => {
      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          TRUST_PROXY_HOPS: ' 0 ',
        }).TRUST_PROXY_HOPS,
      ).toBe(0);
      expect(
        validateEnv({
          DATABASE_URL: validDatabaseUrl,
          TRUST_PROXY_HOPS: ' 10 ',
        }).TRUST_PROXY_HOPS,
      ).toBe(10);

      for (const invalid of [
        '',
        '   ',
        '-1',
        '11',
        '1.5',
        'true',
        'loopback',
      ]) {
        expect(
          () =>
            validateEnv({
              DATABASE_URL: validDatabaseUrl,
              TRUST_PROXY_HOPS: invalid,
            }),
          `Expected TRUST_PROXY_HOPS=${JSON.stringify(invalid)} to fail`,
        ).toThrow(/TRUST_PROXY_HOPS/);
      }
    });
  });

  describe('validateDatabaseUrl', () => {
    it('validates only DATABASE_URL even in production without APP_URL, SMTP_URL, or MAIL_FROM', () => {
      expect(
        validateDatabaseUrl({
          NODE_ENV: 'production',
          DATABASE_URL: `  ${validDatabaseUrl}  `,
        }),
      ).toBe(validDatabaseUrl);
    });

    it('rejects missing or invalid DATABASE_URL without leaking its value', () => {
      expect(() => validateDatabaseUrl({ NODE_ENV: 'production' })).toThrow(
        /DATABASE_URL is required/,
      );

      let caught: unknown;
      try {
        validateDatabaseUrl({
          NODE_ENV: 'production',
          DATABASE_URL: 'http://admin:MigrationSecret99@localhost:5433/db',
        });
      } catch (error: unknown) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(EnvValidationError);
      const message = caught instanceof Error ? caught.message : '';
      expect(message).toContain('DATABASE_URL');
      expect(message).not.toContain('MigrationSecret99');
    });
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
              APP_URL: 'http://localhost:5173',
              SMTP_URL: 'smtp://localhost:1025',
              MAIL_FROM: 'no-reply@projecthub.localhost',
              TRUST_PROXY_HOPS: 1,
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
    expect(appConfig.appUrl).toBe('http://localhost:5173');
    expect(appConfig.smtpUrl).toBe('smtp://localhost:1025');
    expect(appConfig.mailFrom).toBe('no-reply@projecthub.localhost');
    expect(appConfig.trustProxyHops).toBe(1);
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
