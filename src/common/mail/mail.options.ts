import type { SMTPTransportOptions } from 'nodemailer';
import {
  MAIL_CLOSE_TIMEOUT_MS,
  MAIL_CONNECTION_TIMEOUT_MS,
  MAIL_DNS_TIMEOUT_MS,
  MAIL_GREETING_TIMEOUT_MS,
  MAIL_SOCKET_TIMEOUT_MS,
} from './mail.timeouts.js';

const DEFAULT_SMTP_PORT = 587;
const DEFAULT_SMTPS_PORT = 465;

function decodeComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeHost(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

/**
 * Reads only the connection authority from `SMTP_URL`, which the configuration
 * has already validated, and fixes every Nodemailer option in code so query
 * parameters cannot enable logging or alter timeouts.
 */
export function buildSmtpTransportOptions(
  smtpUrl: string,
): SMTPTransportOptions {
  const parsed = new URL(smtpUrl);
  const defaultPort =
    parsed.protocol === 'smtps:' ? DEFAULT_SMTPS_PORT : DEFAULT_SMTP_PORT;
  const port = parsed.port === '' ? defaultPort : Number(parsed.port);
  const secure = parsed.protocol === 'smtps:' || port === DEFAULT_SMTPS_PORT;
  const hasCredentials = parsed.username !== '' || parsed.password !== '';

  return {
    host: normalizeHost(parsed.hostname),
    port,
    secure,
    // Otherwise a server without STARTTLS would get the credentials in clear.
    requireTLS: hasCredentials && !secure,
    ...(hasCredentials
      ? {
          auth: {
            user: decodeComponent(parsed.username),
            pass: decodeComponent(parsed.password),
          },
        }
      : {}),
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
  };
}
