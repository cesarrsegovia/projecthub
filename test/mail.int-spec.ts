import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { format } from 'node:util';
import {
  Controller,
  Get,
  Module,
  type INestApplication,
  type NestApplicationOptions,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import nodemailer from 'nodemailer';
import { DataSource } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import { Public } from '../src/common/access/index.js';
import {
  BackgroundModule,
  BackgroundTasks,
} from '../src/common/background/index.js';
import {
  AppConfigModule,
  AppConfigService,
} from '../src/common/config/index.js';
import { DatabaseModule } from '../src/common/database/index.js';
import { LoggingModule } from '../src/common/logging/index.js';
import {
  MAIL_DELIVERY_ERROR_MESSAGE,
  MailDeliveryError,
  MailModule,
  Mailer,
  type SendMailInput,
} from '../src/common/mail/index.js';
import {
  captureStdout,
  type CapturedStdout,
} from './support/capture-stdout.js';
import { createTestApp } from './support/create-test-app.js';
import { findMessagesFor, waitForMessageFor } from './support/mailpit.js';
import { createSignal } from './support/signal.js';
import {
  reserveClosedPort,
  startSmtpServer,
  startTcpServer,
  type LocalTcpServer,
} from './support/tcp-server.js';
import { setTestEnv, useTestEnv } from './support/test-env.js';

@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    DatabaseModule,
    MailModule,
    BackgroundModule,
  ],
})
class MailIntegrationTestModule {}

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;

interface CapturedOutput extends CapturedStdout {
  /** The lines and what was written with `console`. */
  text: () => string;
  clear: () => void;
}

/**
 * Nodemailer logs with `console.log`, which Vitest intercepts before it reaches
 * `process.stdout`.
 */
function captureOutput(): CapturedOutput {
  const stdout = captureStdout();
  const consoleLines: string[] = [];
  const originalConsole = { ...console };
  for (const method of CONSOLE_METHODS) {
    console[method] = (...args: unknown[]) => {
      consoleLines.push(format(...args));
    };
  }

  return {
    ...stdout,
    text: () => [...stdout.lines, ...consoleLines].join('\n'),
    clear: () => {
      stdout.lines.length = 0;
      consoleLines.length = 0;
    },
    restore: () => {
      stdout.restore();
      Object.assign(console, originalConsole);
    },
  };
}

const ENV = {
  LOG_LEVEL: 'info',
  SMTP_URL: inject('smtpUrl'),
  MAIL_FROM: 'no-reply@projecthub.localhost',
};

async function createMailApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [MailIntegrationTestModule],
  }).compile();

  const options: Readonly<NestApplicationOptions> = { bufferLogs: true };
  const instance = moduleRef.createNestApplication(options);
  instance.useLogger(instance.get(Logger));
  await instance.init();
  return instance;
}

/** Without the application, so it does not depend on `process.env`. */
function createMailer(smtpUrl: string): Mailer {
  return new Mailer(
    new AppConfigService(
      new ConfigService({
        SMTP_URL: smtpUrl,
        MAIL_FROM: 'no-reply@projecthub.localhost',
      }),
    ),
  );
}

async function captureSendError(
  mailer: Mailer,
  input: SendMailInput,
): Promise<MailDeliveryError> {
  let caught: unknown;
  try {
    await mailer.send(input);
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(MailDeliveryError);
  const failure = caught as MailDeliveryError;
  expect(failure.message).toBe(MAIL_DELIVERY_ERROR_MESSAGE);
  expect('cause' in failure).toBe(false);
  return failure;
}

describe('MailModule and BackgroundModule integration', () => {
  useTestEnv(ENV);

  const serversToClose: LocalTcpServer[] = [];
  let app: INestApplication | undefined;
  let stdout: CapturedOutput;

  beforeEach(() => {
    stdout = captureOutput();
  });

  afterEach(async () => {
    if (app !== undefined) {
      await app.close();
      app = undefined;
    }
    while (serversToClose.length > 0) {
      const server = serversToClose.pop();
      if (server !== undefined) {
        await server.close();
      }
    }
    stdout.restore();
  });

  async function bootMailApp(): Promise<INestApplication> {
    app = await createMailApp();
    return app;
  }

  it('delivers a plain-text email to Mailpit with sender, subject, accents, and body intact', async () => {
    const running = await bootMailApp();
    const mailer = running.get(Mailer);

    const recipient = `sofia-${randomUUID()}@example.test`;
    const subject = 'Confirmación de acción — ProjectHub (ñ y tildes: áéíóú)';
    const text =
      'Hola Sofía,\n\nTu invitación a ProjectHub está lista.\nIngresá en: https://app.projecthub.example/invitacion\n\n¡Éxitos!';

    await mailer.send({ to: recipient, subject, text });

    const message = await waitForMessageFor(recipient);
    expect(message.from.address).toBe('no-reply@projecthub.localhost');
    expect(message.to.map((entry) => entry.address)).toEqual([recipient]);
    expect(message.subject).toBe(subject);
    expect(message.text.replace(/\r\n/g, '\n').trimEnd()).toBe(text);
    expect(message.html).toBe('');

    const allForRecipient = await findMessagesFor(recipient);
    expect(allForRecipient).toHaveLength(1);
    expect(allForRecipient[0]?.id).toBe(message.id);
  });

  it('times out waitForMessageFor when no email arrives for a recipient', async () => {
    const missingRecipient = `nobody-${randomUUID()}@example.test`;
    const startedAt = performance.now();

    await expect(
      waitForMessageFor(missingRecipient, {
        timeoutMs: 300,
        pollIntervalMs: 50,
      }),
    ).rejects.toThrow(/Timed out after 300ms/);

    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(250);
  });

  it('blocks header and recipient injection with line breaks without sending anything to Mailpit', async () => {
    const running = await bootMailApp();
    const mailer = running.get(Mailer);

    const victim = `victim-${randomUUID()}@example.test`;
    const injected = `injected-${randomUUID()}@example.test`;

    await expect(
      mailer.send({
        to: `${victim}\r\nBcc: ${injected}`,
        subject: 'Normal subject',
        text: 'Body',
      }),
    ).rejects.toMatchObject({
      name: 'MailDeliveryError',
      message: MAIL_DELIVERY_ERROR_MESSAGE,
      code: 'EENVELOPE',
    });

    await expect(
      mailer.send({
        to: victim,
        subject: `Normal subject\r\nBcc: ${injected}`,
        text: 'Body',
      }),
    ).rejects.toMatchObject({
      name: 'MailDeliveryError',
      message: MAIL_DELIVERY_ERROR_MESSAGE,
      code: 'EENVELOPE',
    });

    expect(await findMessagesFor(victim)).toEqual([]);
    expect(await findMessagesFor(injected)).toEqual([]);
  });

  it('fails fast against a down SMTP server and keeps mail content and credentials out of logs', async () => {
    const closedPort = await reserveClosedPort();
    const smtpUser = 'smtp-secret-user';
    const smtpPass = 'SuperSecretSmtpPass99';
    process.env['SMTP_URL'] =
      `smtp://${smtpUser}:${smtpPass}@127.0.0.1:${closedPort}`;

    const running = await bootMailApp();
    const mailer = running.get(Mailer);
    const background = running.get(BackgroundTasks);
    stdout.clear();

    const recipient = `down-${randomUUID()}@example.test`;
    const subject = 'ResetSecretSubject88';
    const text = 'ResetSecretToken77 in plain text body';

    const failure = await captureSendError(mailer, {
      to: recipient,
      subject,
      text,
    });
    expect(typeof failure.code).toBe('string');

    background.run('send-reset-email', () =>
      mailer.send({ to: recipient, subject, text }),
    );
    await running.close();
    app = undefined;

    const rawLogs = stdout.text();
    expect(rawLogs).not.toContain(recipient);
    expect(rawLogs).not.toContain(subject);
    expect(rawLogs).not.toContain(text);
    expect(rawLogs).not.toContain(smtpUser);
    expect(rawLogs).not.toContain(smtpPass);

    const failureLog = stdout
      .records()
      .find(
        (record) =>
          record['msg'] === 'Background task failed' &&
          record['task'] === 'send-reset-email',
      ) as { err?: Record<string, unknown>; context?: string } | undefined;

    expect(failureLog).toBeDefined();
    expect(failureLog?.context).toBe('BackgroundTasks');
    expect(failureLog?.err?.['type']).toBe('MailDeliveryError');
    expect(failureLog?.err?.['message']).toBe(MAIL_DELIVERY_ERROR_MESSAGE);
    expect(typeof failureLog?.err?.['code']).toBe('string');
    expect(failureLog?.err?.['cause']).toBeUndefined();
  });

  it('logs sync and async BackgroundTasks failures without unhandledRejection and drains pending work before closing the database', async () => {
    const running = await bootMailApp();
    const background = running.get(BackgroundTasks);
    const dataSource = running.get(DataSource);
    const mailer = running.get(Mailer);
    stdout.clear();

    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    const recipient = `shutdown-${randomUUID()}@example.test`;
    let dbStillOpenDuringTask = false;

    try {
      background.run('sync-boom', () => {
        throw new Error('synchronous task failure');
      });

      background.run('async-boom', async () => {
        await delay(50);
        throw new Error('asynchronous task failure');
      });

      background.run('drain-db-and-mail', async () => {
        await delay(200);
        const rows =
          await dataSource.query<Array<{ alive: number }>>('SELECT 1 AS alive');
        dbStillOpenDuringTask = rows[0]?.alive === 1;
        await mailer.send({
          to: recipient,
          subject: 'Correo al apagar',
          text: 'Enviado antes de cerrar la aplicación.',
        });
      });

      await running.close();
      app = undefined;
      await new Promise((resolve) => setImmediate(resolve));

      expect(unhandledRejections).toEqual([]);
      expect(dbStillOpenDuringTask).toBe(true);

      const delivered = await waitForMessageFor(recipient);
      expect(delivered.subject).toBe('Correo al apagar');

      const records = stdout.records();
      expect(
        records.find(
          (record) =>
            record['msg'] === 'Background task failed' &&
            record['task'] === 'sync-boom',
        ),
      ).toMatchObject({
        context: 'BackgroundTasks',
        err: { type: 'Error', message: 'synchronous task failure' },
      });
      expect(
        records.find(
          (record) =>
            record['msg'] === 'Background task failed' &&
            record['task'] === 'async-boom',
        ),
      ).toMatchObject({
        context: 'BackgroundTasks',
        err: { type: 'Error', message: 'asynchronous task failure' },
      });
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('waits for a task added by a request in progress after the shutdown started', async () => {
    const entered = createSignal();
    const release = createSignal();
    const recipient = `in-flight-${randomUUID()}@example.test`;
    let rows: unknown;

    @Public()
    @Controller('in-flight')
    class InFlightController {
      constructor(
        private readonly background: BackgroundTasks,
        private readonly dataSource: DataSource,
        private readonly mailer: Mailer,
      ) {}

      @Get()
      async run(): Promise<{ ok: boolean }> {
        entered.resolve();
        await release.promise;
        this.background.run('late-task', async () => {
          await delay(300);
          rows = await this.dataSource.query('SELECT 1 AS alive');
          await this.mailer.send({
            to: recipient,
            subject: 'Correo de una petición en curso',
            text: 'Enviado durante el apagado.',
          });
        });
        return { ok: true };
      }
    }

    @Module({
      imports: [MailModule, BackgroundModule],
      controllers: [InFlightController],
    })
    class InFlightModule {}

    const running = await createTestApp(InFlightModule);
    app = running;
    const dataSource = running.get(DataSource);
    await running.listen(0, '127.0.0.1');
    const server = running.getHttpServer() as HttpServer;
    const { port } = server.address() as AddressInfo;

    const response = fetch(`http://127.0.0.1:${port}/in-flight`);
    await entered.promise;
    const closing = running.close();
    // Nest closes the server once `beforeApplicationShutdown` has finished.
    while (server.listening) {
      await delay(10);
    }
    expect(dataSource.isInitialized).toBe(true);
    release.resolve();

    expect((await response).status).toBe(200);
    await closing;
    app = undefined;

    expect(rows).toEqual([{ alive: 1 }]);
    expect(dataSource.isInitialized).toBe(false);
    expect(await findMessagesFor(recipient)).toHaveLength(1);
    expect(stdout.text()).not.toContain('Background task failed');
  });

  it('sends neither user nor password to a server without STARTTLS', async () => {
    const smtpUser = 'plain-user';
    const smtpPass = 'PlainSecretPass55';
    const received: string[] = [];
    // Would accept the login and the message if they were sent.
    const server = await startSmtpServer((command, socket) => {
      received.push(command);
      if (command.startsWith('EHLO')) {
        socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
      } else if (command.startsWith('STARTTLS')) {
        socket.write('502 Command not implemented\r\n');
      } else if (command.startsWith('AUTH')) {
        socket.write('235 Authenticated\r\n');
      } else {
        socket.write('250 OK\r\n');
      }
    });
    serversToClose.push(server);

    const failure = await captureSendError(
      createMailer(`smtp://${smtpUser}:${smtpPass}@127.0.0.1:${server.port}`),
      { to: 'ana@example.test', subject: 'Subject', text: 'Body' },
    );

    expect(failure.code).toBe('ETLS');
    expect(received).toHaveLength(2);
    expect(received[0]).toMatch(/^EHLO /);
    expect(received[1]).toBe('STARTTLS');
  });

  it('captures the own log of Nodemailer, so its absence can be checked', async () => {
    const port = await reserveClosedPort();
    const recipient = `logged-${randomUUID()}@example.test`;
    const transporter = nodemailer.createTransport({
      host: '127.0.0.1',
      port,
      logger: true,
      debug: true,
    });

    await expect(
      transporter.sendMail({
        from: 'no-reply@projecthub.localhost',
        to: recipient,
        text: 'Body',
      }),
    ).rejects.toMatchObject({ code: 'ESOCKET' });

    expect(stdout.text()).toContain('Sending mail using SMTP');
    expect(stdout.lines).toEqual([]);
  });
});

// Each one waits for a time limit: they run at the same time, share the output
// and do not change `process.env`.
describe.concurrent('Time limits of the mail and the background tasks', () => {
  const servers: LocalTcpServer[] = [];
  let output: CapturedOutput;
  let restoreEnv: () => void;

  beforeAll(() => {
    output = captureOutput();
    restoreEnv = setTestEnv(ENV);
  });

  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
    output.restore();
    restoreEnv();
  });

  it('enforces the 5-second timeout on a mute SMTP server and ignores query parameters in SMTP_URL', async () => {
    const muteServer = await startTcpServer(() => {
      // Accept TCP connection and stay silent so greetingTimeout fires.
    });
    servers.push(muteServer);

    const smtpUser = 'mute-user';
    const smtpPass = 'MuteSecretPass42';
    const recipient = `mute-${randomUUID()}@example.test`;
    const subject = 'MuteSecretSubject42';
    const text = 'MuteSecretBody42';

    // Direct instantiation bypasses env validation to prove Mailer itself
    // ignores query options such as ?logger=true&debug=true&greetingTimeout=60000.
    const mailer = createMailer(
      `smtp://${smtpUser}:${smtpPass}@127.0.0.1:${muteServer.port}?logger=true&debug=true&transactionLog=true&greetingTimeout=60000&connectionTimeout=60000&socketTimeout=60000`,
    );

    const startedAt = performance.now();
    const failure = await captureSendError(mailer, {
      to: recipient,
      subject,
      text,
    });
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeGreaterThanOrEqual(4_500);
    expect(elapsedMs).toBeLessThan(7_000);
    expect(failure.code).toBe('ETIMEDOUT');

    const rawLogs = output.text();
    expect(rawLogs).not.toContain('Sending mail using SMTP');
    expect(rawLogs).not.toContain(recipient);
    expect(rawLogs).not.toContain(subject);
    expect(rawLogs).not.toContain(text);
    expect(rawLogs).not.toContain(smtpUser);
    expect(rawLogs).not.toContain(smtpPass);
  });

  it('enforces the 5-second send timeout when the SMTP server greets and then goes silent', async () => {
    const silentAfterGreeting = await startTcpServer((socket) => {
      socket.write('220 localhost ESMTP ready\r\n');
    });
    servers.push(silentAfterGreeting);

    const recipient = `silent-send-${randomUUID()}@example.test`;
    const startedAt = performance.now();
    const failure = await captureSendError(
      createMailer(`smtp://127.0.0.1:${silentAfterGreeting.port}`),
      {
        to: recipient,
        subject: 'SilentSendSubject',
        text: 'SilentSendBody',
      },
    );
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeGreaterThanOrEqual(4_500);
    expect(elapsedMs).toBeLessThan(7_000);
    expect(failure.code).toBe('ETIMEDOUT');
    expect(output.text()).not.toContain(recipient);
  });

  // Both reply before the 5 seconds without activity, so only the limit of the
  // whole send can stop them.
  it.each<[string, (socket: Socket) => void]>([
    [
      'takes 4 seconds for each reply',
      (socket) => {
        setTimeout(() => socket.write('220 localhost ESMTP\r\n'), 4_000);
        socket.on('data', () => {
          setTimeout(() => socket.write('250 OK\r\n'), 4_000);
        });
      },
    ],
    [
      'sends a continuation line every 4 seconds without end',
      (socket) => {
        socket.write('220 localhost ESMTP\r\n');
        const timer = setInterval(
          () => socket.write('250-still working\r\n'),
          4_000,
        );
        socket.on('close', () => {
          clearInterval(timer);
        });
      },
    ],
  ])(
    'ends the send and closes the connection within 8 seconds if the server %s',
    async (_label, onConnection) => {
      const closed = createSignal();
      const server = await startTcpServer((socket) => {
        // A late reply may find the connection already closed.
        socket.on('error', () => undefined);
        socket.on('close', closed.resolve);
        // Without reading, it would not see the client close the connection.
        socket.resume();
        onConnection(socket);
      });
      servers.push(server);

      const recipient = `slow-${randomUUID()}@example.test`;
      const startedAt = performance.now();
      const failure = await captureSendError(
        createMailer(`smtp://127.0.0.1:${server.port}`),
        { to: recipient, subject: 'SlowSubject', text: 'SlowBody' },
      );
      const sendMs = performance.now() - startedAt;
      await closed.promise;
      const closeMs = performance.now() - startedAt;

      expect(sendMs).toBeGreaterThanOrEqual(7_000);
      expect(sendMs).toBeLessThanOrEqual(8_000);
      expect(closeMs).toBeLessThanOrEqual(8_000);
      expect(failure.code).toBe('EABORT');
      expect(output.text()).not.toContain(recipient);
    },
  );

  it('stops waiting for hung background tasks after 10 seconds during shutdown, logs a warning, and continues', async () => {
    const running = await createMailApp();
    const background = running.get(BackgroundTasks);

    let releaseHungTask: (() => void) | undefined;
    background.run(
      'hung-task',
      () =>
        new Promise<void>((resolve) => {
          releaseHungTask = resolve;
        }),
    );

    const startedAt = performance.now();
    await running.close();
    const elapsedMs = performance.now() - startedAt;

    releaseHungTask?.();

    expect(elapsedMs).toBeGreaterThanOrEqual(9_500);
    expect(elapsedMs).toBeLessThan(13_500);

    const warningLog = output
      .records()
      .find(
        (record) =>
          record['msg'] ===
          'Timed out waiting for background tasks during shutdown',
      );
    expect(warningLog).toMatchObject({
      context: 'BackgroundTasks',
      pendingTasks: ['hung-task'],
      count: 1,
    });
  });
});
