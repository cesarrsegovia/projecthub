import type { Response } from 'supertest';
import { expect } from 'vitest';

export function expectError(
  response: Response | undefined,
  status: number,
  code: string,
): void {
  expect(response?.status, response?.text).toBe(status);
  expect(response?.body).toMatchObject({ statusCode: status, code });
}
