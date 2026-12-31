import { Injectable } from '@nestjs/common';
import nodemailer, {
  type SMTPSentMessageInfo,
  type SMTPTransportOptions,
  type Transporter,
} from 'nodemailer';
import { AppConfigService } from '../config/index.js';
import { isDeliverableEmail } from '../email/index.js';
import { MailDeliveryError } from './mail.errors.js';
import { buildSmtpTransportOptions } from './mail.options.js';
import { MAIL_SEND_TIMEOUT_MS } from './mail.timeouts.js';

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
}

function hasForbiddenHeaderChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

function extractErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  return typeof error.code === 'string' && error.code.length > 0
    ? error.code
    : undefined;
}

@Injectable()
export class Mailer {
  private readonly from: string;
  // Without a pool, each send opens and closes its own connection: there is
  // nothing to close at shutdown.
  private readonly transporter: Transporter<
    SMTPSentMessageInfo,
    SMTPTransportOptions
  >;

  constructor(config: AppConfigService) {
    this.from = config.mailFrom;
    this.transporter = nodemailer.createTransport(
      buildSmtpTransportOptions(config.smtpUrl),
    );
  }

  /** Any failure is a `MailDeliveryError`. */
  async send({ to, subject, text }: SendMailInput): Promise<void> {
    try {
      if (!isDeliverableEmail(to) || hasForbiddenHeaderChars(subject)) {
        throw new MailDeliveryError('EENVELOPE');
      }

      const info = await this.transporter.sendMail({
        from: this.from,
        to,
        subject,
        text,
        envelope: {
          from: this.from,
          to: [to],
        },
        // Nodemailer closes the connection when it aborts.
        signal: AbortSignal.timeout(MAIL_SEND_TIMEOUT_MS),
      });
      if (info.rejected.length > 0) {
        throw new MailDeliveryError('EENVELOPE');
      }
    } catch (error: unknown) {
      if (error instanceof MailDeliveryError) {
        throw error;
      }
      throw new MailDeliveryError(extractErrorCode(error));
    }
  }
}
