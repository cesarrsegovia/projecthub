import { isDeliverableEmail } from '../email/index.js';

const NODE_ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const DEFAULT_PORT = 3000;
export const DEFAULT_NODE_ENV: NodeEnvironment = 'development';
export const DEFAULT_LOG_LEVEL: LogLevel = 'info';
export const DEFAULT_APP_URL = 'http://localhost:5173';
export const DEFAULT_SMTP_URL = 'smtp://localhost:1025';
export const DEFAULT_MAIL_FROM = 'no-reply@projecthub.localhost';
export const DEFAULT_TRUST_PROXY_HOPS = 0;

export interface EnvConfig {
  NODE_ENV: NodeEnvironment;
  PORT: number;
  LOG_LEVEL: LogLevel;
  DATABASE_URL: string;
  APP_URL: string;
  SMTP_URL: string;
  MAIL_FROM: string;
  TRUST_PROXY_HOPS: number;
}

export class EnvValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration: ${issues.join('; ')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

function hasControlOrWhitespace(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function parseChoice<T extends string>(
  name: string,
  value: string | undefined,
  choices: readonly T[],
  defaultChoice: T,
  issues: string[],
): T {
  if (value === undefined) {
    return defaultChoice;
  }
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) {
    issues.push(`${name} must be one of ${choices.join(', ')}`);
  }
  return choice ?? defaultChoice;
}

function parseIntegerRange(
  name: string,
  value: string | undefined,
  min: number,
  max: number,
  defaultValue: number,
  issues: string[],
): number {
  if (value === undefined) {
    return defaultValue;
  }
  const digits = value.trim();
  const parsed = Number(digits);
  if (!/^\d+$/.test(digits) || parsed < min || parsed > max) {
    issues.push(`${name} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

function isValidPostgresUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return false;
    }
    if (parsed.hostname.length === 0) {
      return false;
    }
    const dbName = parsed.pathname.replace(/^\/+/, '');
    return dbName.length > 0;
  } catch {
    return false;
  }
}

function parseDatabaseUrl(value: string | undefined, issues: string[]): string {
  const url = value?.trim() ?? '';
  if (url.length === 0) {
    issues.push('DATABASE_URL is required');
  } else if (!isValidPostgresUrl(url)) {
    issues.push('DATABASE_URL must be a valid PostgreSQL connection URL');
  }
  return url;
}

// On the text and not on the parsed URL, which hides an empty query or
// fragment and resolves paths like `/x/..`.
const AUTHORITY_URL_PATTERN = /^([a-z]+:)\/\/[^/?#]+\/?$/i;

/** Accepts only a scheme and an authority, with an optional final slash. */
function parseAuthorityUrl(
  value: string,
  protocols: readonly string[],
): URL | undefined {
  const protocol = AUTHORITY_URL_PATTERN.exec(value)?.[1]?.toLowerCase();
  if (
    protocol === undefined ||
    !protocols.includes(protocol) ||
    hasControlOrWhitespace(value)
  ) {
    return undefined;
  }
  const parsed = URL.parse(value);
  return parsed === null || parsed.port === '0' ? undefined : parsed;
}

function parseAppUrl(
  text: string | undefined,
  isProduction: boolean,
  issues: string[],
): string {
  if (text === undefined) {
    return '';
  }
  if (text === '') {
    issues.push('APP_URL must be a valid HTTP or HTTPS origin');
    return '';
  }

  // `URL` drops empty credentials and reads `\` as `/`.
  const parsed = /[@\\]/.test(text)
    ? undefined
    : parseAuthorityUrl(text, ['http:', 'https:']);
  if (parsed === undefined || parsed.hostname.includes('*')) {
    issues.push(
      'APP_URL must be a valid HTTP or HTTPS origin without path, query, fragment, or credentials',
    );
    return '';
  }

  if (
    isProduction &&
    parsed.protocol !== 'https:' &&
    parsed.hostname !== 'localhost'
  ) {
    issues.push(
      'APP_URL must use https in production unless the host is localhost',
    );
  }
  return parsed.origin;
}

function isValidSmtpUrl(value: string): boolean {
  const parsed = parseAuthorityUrl(value, ['smtp:', 'smtps:']);
  // `URL` only checks the host in full with the schemes it knows.
  return parsed !== undefined && URL.canParse(`http://${parsed.host}`);
}

function parseSmtpUrl(text: string | undefined, issues: string[]): string {
  if (text !== undefined && !isValidSmtpUrl(text)) {
    issues.push('SMTP_URL must be a valid SMTP connection URL');
  }
  return text ?? '';
}

function parseMailFrom(text: string | undefined, issues: string[]): string {
  if (text !== undefined && !isDeliverableEmail(text)) {
    issues.push('MAIL_FROM must be a valid email address');
  }
  return text ?? '';
}

export function validateDatabaseUrl(
  raw: Readonly<Record<string, string | undefined>>,
): string {
  const issues: string[] = [];
  const databaseUrl = parseDatabaseUrl(raw['DATABASE_URL'], issues);
  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }
  return databaseUrl;
}

export function validateEnv(
  raw: Readonly<Record<string, string | undefined>>,
): EnvConfig {
  const issues: string[] = [];
  const nodeEnv = parseChoice(
    'NODE_ENV',
    raw['NODE_ENV'],
    NODE_ENVIRONMENTS,
    DEFAULT_NODE_ENV,
    issues,
  );
  const isProduction = nodeEnv === 'production';

  /**
   * For what has no safe default in production, where it is required. Undefined
   * if it is missing there, which is already in `issues`.
   */
  function readRequiredInProduction(
    name: 'APP_URL' | 'SMTP_URL' | 'MAIL_FROM',
    defaultValue: string,
  ): string | undefined {
    const text = (raw[name] ?? (isProduction ? '' : defaultValue)).trim();
    if (isProduction && text === '') {
      issues.push(`${name} is required in production`);
      return undefined;
    }
    return text;
  }

  const config: EnvConfig = {
    NODE_ENV: nodeEnv,
    PORT: parseIntegerRange(
      'PORT',
      raw['PORT'],
      1,
      65535,
      DEFAULT_PORT,
      issues,
    ),
    LOG_LEVEL: parseChoice(
      'LOG_LEVEL',
      raw['LOG_LEVEL'],
      LOG_LEVELS,
      DEFAULT_LOG_LEVEL,
      issues,
    ),
    DATABASE_URL: parseDatabaseUrl(raw['DATABASE_URL'], issues),
    APP_URL: parseAppUrl(
      readRequiredInProduction('APP_URL', DEFAULT_APP_URL),
      isProduction,
      issues,
    ),
    SMTP_URL: parseSmtpUrl(
      readRequiredInProduction('SMTP_URL', DEFAULT_SMTP_URL),
      issues,
    ),
    MAIL_FROM: parseMailFrom(
      readRequiredInProduction('MAIL_FROM', DEFAULT_MAIL_FROM),
      issues,
    ),
    TRUST_PROXY_HOPS: parseIntegerRange(
      'TRUST_PROXY_HOPS',
      raw['TRUST_PROXY_HOPS'],
      0,
      10,
      DEFAULT_TRUST_PROXY_HOPS,
      issues,
    ),
  };

  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }
  return config;
}
