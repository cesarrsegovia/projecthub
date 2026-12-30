import { vi } from 'vitest';

export interface CapturedStdout {
  lines: string[];
  /** Every line parsed as JSON: fails if one is not. */
  records: () => Array<Record<string, unknown>>;
  restore: () => void;
}

/** Collects what the application logger writes, one entry per line. */
export function captureStdout(): CapturedStdout {
  const lines: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    const text =
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    lines.push(...text.split('\n').filter((line) => line.trim().length > 0));
    return true;
  });
  return {
    lines,
    records: () =>
      lines.map((line) => JSON.parse(line) as Record<string, unknown>),
    restore: () => {
      spy.mockRestore();
    },
  };
}
