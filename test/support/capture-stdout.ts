import { vi } from 'vitest';

/** Collects what the application logger writes, one entry per line. */
export function captureStdout(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    const text =
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    lines.push(...text.split('\n').filter((line) => line.trim().length > 0));
    return true;
  });
  return {
    lines,
    restore: () => {
      spy.mockRestore();
    },
  };
}
