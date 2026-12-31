export interface CapturedStdout {
  lines: string[];
  /** Every line parsed as JSON: fails if one is not. */
  records: () => Array<Record<string, unknown>>;
  restore: () => void;
}

/**
 * Collects what the application logger writes, one entry per line. A plain
 * replacement and not a spy: Vitest restores the spies before each test, also
 * while others run at the same time.
 */
export function captureStdout(): CapturedStdout {
  const lines: string[] = [];
  const { stdout } = process;
  const originalWrite = stdout.write.bind(stdout);
  stdout.write = (chunk: string | Uint8Array) => {
    const text =
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    lines.push(...text.split('\n').filter((line) => line.trim().length > 0));
    return true;
  };
  return {
    lines,
    records: () =>
      lines.map((line) => JSON.parse(line) as Record<string, unknown>),
    restore: () => {
      stdout.write = originalWrite;
    },
  };
}
