import type { LoggerContract } from '../common/logger.js';

export function looseTypeImport(logger: LoggerContract): string {
  return logger.level;
}
