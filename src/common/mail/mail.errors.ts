export const MAIL_DELIVERY_ERROR_MESSAGE = 'Failed to send email';

/**
 * Replaces Nodemailer errors with a fixed message and no `cause` so recipient
 * addresses, message contents, credentials, or server replies never reach logs.
 */
export class MailDeliveryError extends Error {
  readonly code?: string;

  constructor(code?: string) {
    super(MAIL_DELIVERY_ERROR_MESSAGE);
    this.name = 'MailDeliveryError';
    if (code !== undefined) {
      this.code = code;
    }
  }
}
