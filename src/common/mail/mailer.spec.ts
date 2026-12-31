import { ConfigService } from '@nestjs/config';
import nodemailer, {
  type SMTPSentMessageInfo,
  type SMTPTransportOptions,
  type Transporter,
} from 'nodemailer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EnvConfig } from '../config/env.validation.js';
import { AppConfigService } from '../config/index.js';
import {
  MAIL_DELIVERY_ERROR_MESSAGE,
  MailDeliveryError,
} from './mail.errors.js';
import { buildSmtpTransportOptions } from './mail.options.js';
import {
  MAIL_CLOSE_TIMEOUT_MS,
  MAIL_CONNECTION_TIMEOUT_MS,
  MAIL_DNS_TIMEOUT_MS,
  MAIL_GREETING_TIMEOUT_MS,
  MAIL_SOCKET_TIMEOUT_MS,
} from './mail.timeouts.js';
import { Mailer, type SendMailInput } from './mailer.service.js';

function createConfigStub(
  overrides: { smtpUrl?: string; mailFrom?: string } = {},
): AppConfigService {
  const configService = new ConfigService<EnvConfig, true>({
    NODE_ENV: 'test',
    PORT: 3000,
    LOG_LEVEL: 'silent',
    DATABASE_URL:
      'postgresql://projecthub:projecthub@127.0.0.1:5433/projecthub',
    APP_URL: 'http://localhost:5173',
    SMTP_URL: overrides.smtpUrl ?? 'smtp://127.0.0.1:1025',
    MAIL_FROM: overrides.mailFrom ?? 'no-reply@projecthub.localhost',
    TRUST_PROXY_HOPS: 0,
  });
  return new AppConfigService(configService);
}

describe('buildSmtpTransportOptions', () => {
  it('parses smtp and smtps URLs with default ports, IPv6, and encoded credentials', () => {
    expect(buildSmtpTransportOptions('smtp://127.0.0.1:1025')).toEqual({
      host: '127.0.0.1',
      port: 1025,
      secure: false,
      requireTLS: false,
      connectionTimeout: MAIL_CONNECTION_TIMEOUT_MS,
      greetingTimeout: MAIL_GREETING_TIMEOUT_MS,
      socketTimeout: MAIL_SOCKET_TIMEOUT_MS,
      dnsTimeout: MAIL_DNS_TIMEOUT_MS,
      socketCloseTimeout: MAIL_CLOSE_TIMEOUT_MS,
      logger: false,
      debug: false,
      transactionLog: false,
      disableFileAccess: true,
      disableUrlAccess: true,
    });

    expect(buildSmtpTransportOptions('smtp://mail.example.test')).toMatchObject(
      {
        host: 'mail.example.test',
        port: 587,
        secure: false,
      },
    );

    expect(
      buildSmtpTransportOptions(
        'smtps://mailer%40example.test:p%40ss%2Fword@mail.example.test',
      ),
    ).toMatchObject({
      host: 'mail.example.test',
      port: 465,
      secure: true,
      requireTLS: false,
      auth: {
        user: 'mailer@example.test',
        pass: 'p@ss/word',
      },
    });

    expect(buildSmtpTransportOptions('smtp://[::1]:1025/')).toMatchObject({
      host: '::1',
      port: 1025,
      secure: false,
    });
  });

  it('ignores query parameters in SMTP_URL so logging and timeouts remain fixed in code', () => {
    const options = buildSmtpTransportOptions(
      'smtp://user:secret@127.0.0.1:1025?logger=true&debug=true&transactionLog=true&connectionTimeout=99999&greetingTimeout=99999&socketTimeout=99999&dnsTimeout=99999&pool=true&sendmail=true&tls.rejectUnauthorized=false',
    );

    expect(options).toEqual({
      host: '127.0.0.1',
      port: 1025,
      secure: false,
      requireTLS: true,
      auth: { user: 'user', pass: 'secret' },
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 5_000,
      dnsTimeout: 5_000,
      socketCloseTimeout: 500,
      logger: false,
      debug: false,
      transactionLog: false,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    expect('url' in options).toBe(false);
    expect('pool' in options).toBe(false);
    expect('sendmail' in options).toBe(false);
    expect('tls' in options).toBe(false);
  });
});

describe('Mailer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createMailerWithMockTransport(
    sendMailImpl: (options: unknown) => Promise<Partial<SMTPSentMessageInfo>>,
    configOverrides?: Partial<Pick<AppConfigService, 'smtpUrl' | 'mailFrom'>>,
  ) {
    const sendMail = vi.fn(sendMailImpl);
    const transporter = {
      sendMail,
    } as unknown as Transporter<SMTPSentMessageInfo, SMTPTransportOptions>;

    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue(transporter);

    const mailer = new Mailer(createConfigStub(configOverrides));
    return { mailer, sendMail, createTransportSpy };
  }

  it('sends plain-text mail with explicit envelope and ignores any extra runtime fields', async () => {
    const { mailer, sendMail, createTransportSpy } =
      createMailerWithMockTransport(() =>
        Promise.resolve({ accepted: ['ana@example.test'], rejected: [] }),
      );

    expect(createTransportSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        port: 1025,
        connectionTimeout: 5_000,
        greetingTimeout: 5_000,
        socketTimeout: 5_000,
        logger: false,
        debug: false,
      }),
    );

    const runtimeInput = {
      to: 'ana@example.test',
      subject: 'Confirmación de acción',
      text: 'Línea 1\nLínea 2 con ñ y tildes: áéíóú',
      html: '<p>should never be forwarded</p>',
      bcc: 'attacker@example.test',
      headers: { 'X-Injected': '1' },
    } as unknown as SendMailInput;

    await mailer.send(runtimeInput);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith({
      from: 'no-reply@projecthub.localhost',
      to: 'ana@example.test',
      subject: 'Confirmación de acción',
      text: 'Línea 1\nLínea 2 con ñ y tildes: áéíóú',
      envelope: {
        from: 'no-reply@projecthub.localhost',
        to: ['ana@example.test'],
      },
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it('rejects header or recipient injection in to and subject before touching SMTP', async () => {
    const { mailer, sendMail } = createMailerWithMockTransport(() =>
      Promise.resolve({ accepted: [], rejected: [] }),
    );

    const invalidInputs: SendMailInput[] = [
      {
        to: 'victim@example.test\r\nBcc: evil@example.test',
        subject: 'Normal',
        text: 'Body',
      },
      {
        to: 'victim@example.test\nevil@example.test',
        subject: 'Normal',
        text: 'Body',
      },
      {
        to: 'victim@example.test, evil@example.test',
        subject: 'Normal',
        text: 'Body',
      },
      {
        to: 'victim@example.test; evil@example.test',
        subject: 'Normal',
        text: 'Body',
      },
      {
        to: 'Victim <victim@example.test>',
        subject: 'Normal',
        text: 'Body',
      },
      {
        to: 'victim@example.test',
        subject: 'Hola\r\nBcc: evil@example.test',
        text: 'Body',
      },
      {
        to: 'victim@example.test',
        subject: 'Hola\nX-Injected: true',
        text: 'Body',
      },
      {
        to: 'victim@example.test',
        subject: 'Hola\rX-Injected: true',
        text: 'Body',
      },
      {
        to: 'victim@example.test',
        subject: 'Hola\0NUL',
        text: 'Body',
      },
      {
        to: 'victim@example.test',
        subject: 'Hola\u2028LineSep',
        text: 'Body',
      },
    ];

    for (const input of invalidInputs) {
      let caught: unknown;
      try {
        await mailer.send(input);
      } catch (error: unknown) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(MailDeliveryError);
      const err = caught as MailDeliveryError;
      expect(err.message).toBe(MAIL_DELIVERY_ERROR_MESSAGE);
      expect(err.code).toBe('EENVELOPE');
      expect(err.cause).toBeUndefined();
      expect('cause' in err).toBe(false);
      expect(err.message).not.toContain('victim@example.test');
      expect(err.message).not.toContain('evil@example.test');
      expect(err.message).not.toContain('X-Injected');
    }

    expect(sendMail).not.toHaveBeenCalled();
  });

  it.each([
    ['a lone surrogate', 'ana\uD800@example.test'],
    ['a lone surrogate in the domain', 'ana@exam\uDC00ple.test'],
    ['something that is not a text', 7 as unknown as string],
    ['a quoted local part', '"ana"@example.test'],
    ['text outside ASCII', 'aña@example.test'],
    ['more than 254 characters', `${'a'.repeat(64)}@${'b.'.repeat(93)}test`],
  ])(
    'also fails with MailDeliveryError if the recipient has %s',
    async (_case, to) => {
      const { mailer, sendMail } = createMailerWithMockTransport(() =>
        Promise.resolve({ accepted: [], rejected: [] }),
      );

      const failure: unknown = await mailer
        .send({ to, subject: 'Normal', text: 'Body' })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(MailDeliveryError);
      expect(failure).toMatchObject({ message: MAIL_DELIVERY_ERROR_MESSAGE });
      expect('cause' in (failure as object)).toBe(false);
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it('replaces Nodemailer errors with MailDeliveryError keeping only the original code and no cause', async () => {
    const rawError = Object.assign(
      new Error(
        'Recipient command failed: 550 5.1.1 <secret.user@example.test>: User unknown',
      ),
      {
        code: 'EENVELOPE',
        response: '550 5.1.1 <secret.user@example.test>: User unknown',
        rejected: ['secret.user@example.test'],
      },
    );

    const { mailer } = createMailerWithMockTransport(() =>
      Promise.reject(rawError),
    );

    let caught: unknown;
    try {
      await mailer.send({
        to: 'secret.user@example.test',
        subject: 'Secret subject line',
        text: 'Secret body token-12345',
      });
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MailDeliveryError);
    const err = caught as MailDeliveryError;
    expect(err.name).toBe('MailDeliveryError');
    expect(err.message).toBe(MAIL_DELIVERY_ERROR_MESSAGE);
    expect(err.code).toBe('EENVELOPE');
    expect(err.cause).toBeUndefined();
    expect('cause' in err).toBe(false);
    expect('response' in err).toBe(false);
    expect('rejected' in err).toBe(false);
    expect(JSON.stringify(err)).not.toContain('secret.user@example.test');
    expect(err.stack ?? '').not.toContain('secret.user@example.test');
  });

  it('leaves code undefined when the underlying error has no string code', async () => {
    const { mailer } = createMailerWithMockTransport(() =>
      Promise.reject(new Error('unexpected failure for bob@example.test')),
    );

    let caught: unknown;
    try {
      await mailer.send({
        to: 'bob@example.test',
        subject: 'Subject',
        text: 'Text',
      });
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MailDeliveryError);
    const err = caught as MailDeliveryError;
    expect(err.message).toBe(MAIL_DELIVERY_ERROR_MESSAGE);
    expect(err.code).toBeUndefined();
    expect('cause' in err).toBe(false);
  });
});
