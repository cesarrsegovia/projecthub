export const NODE_ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

export const LOG_LEVELS = [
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

function isNodeEnvironment(value: string): value is NodeEnvironment {
  return (NODE_ENVIRONMENTS as readonly string[]).includes(value);
}

function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

function parsePort(rawPort: unknown): number | null {
  if (rawPort === undefined) {
    return DEFAULT_PORT;
  }

  if (typeof rawPort === 'number') {
    if (Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535) {
      return rawPort;
    }
    return null;
  }

  if (typeof rawPort === 'string') {
    const trimmed = rawPort.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
      return parsed;
    }
    return null;
  }

  return null;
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

export function validateEnv(raw: Record<string, unknown>): EnvConfig {
  const issues: string[] = [];

  let nodeEnv: NodeEnvironment = DEFAULT_NODE_ENV;
  const rawNodeEnv = raw['NODE_ENV'];
  if (rawNodeEnv !== undefined) {
    if (typeof rawNodeEnv !== 'string' || !isNodeEnvironment(rawNodeEnv)) {
      issues.push(`NODE_ENV must be one of ${NODE_ENVIRONMENTS.join(', ')}`);
    } else {
      nodeEnv = rawNodeEnv;
    }
  }

  const port = parsePort(raw['PORT']);
  if (port === null) {
    issues.push('PORT must be an integer between 1 and 65535');
  }

  let logLevel: LogLevel = DEFAULT_LOG_LEVEL;
  const rawLogLevel = raw['LOG_LEVEL'];
  if (rawLogLevel !== undefined) {
    if (typeof rawLogLevel !== 'string' || !isLogLevel(rawLogLevel)) {
      issues.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
    } else {
      logLevel = rawLogLevel;
    }
  }

  let databaseUrl = '';
  const rawDatabaseUrl = raw['DATABASE_URL'];
  if (
    rawDatabaseUrl === undefined ||
    (typeof rawDatabaseUrl === 'string' && rawDatabaseUrl.trim().length === 0)
  ) {
    issues.push('DATABASE_URL is required');
  } else if (
    typeof rawDatabaseUrl !== 'string' ||
    !isValidPostgresUrl(rawDatabaseUrl)
  ) {
    issues.push('DATABASE_URL must be a valid PostgreSQL connection URL');
  } else {
    databaseUrl = rawDatabaseUrl;
  }

  if (issues.length > 0 || port === null) {
    throw new EnvValidationError(issues);
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    LOG_LEVEL: logLevel,
    DATABASE_URL: databaseUrl,
  };
}
