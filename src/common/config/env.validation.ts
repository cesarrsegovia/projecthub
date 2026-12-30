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

export interface EnvConfig {
  NODE_ENV: NodeEnvironment;
  PORT: number;
  LOG_LEVEL: LogLevel;
  DATABASE_URL: string;
}

export class EnvValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration: ${issues.join('; ')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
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

function parsePort(value: string | undefined, issues: string[]): number {
  if (value === undefined) {
    return DEFAULT_PORT;
  }
  const digits = value.trim();
  const port = Number(digits);
  if (!/^\d+$/.test(digits) || port < 1 || port > 65535) {
    issues.push('PORT must be an integer between 1 and 65535');
  }
  return port;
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

export function validateEnv(
  raw: Readonly<Record<string, string | undefined>>,
): EnvConfig {
  const issues: string[] = [];
  const config: EnvConfig = {
    NODE_ENV: parseChoice(
      'NODE_ENV',
      raw['NODE_ENV'],
      NODE_ENVIRONMENTS,
      DEFAULT_NODE_ENV,
      issues,
    ),
    PORT: parsePort(raw['PORT'], issues),
    LOG_LEVEL: parseChoice(
      'LOG_LEVEL',
      raw['LOG_LEVEL'],
      LOG_LEVELS,
      DEFAULT_LOG_LEVEL,
      issues,
    ),
    DATABASE_URL: parseDatabaseUrl(raw['DATABASE_URL'], issues),
  };

  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }
  return config;
}
