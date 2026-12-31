import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AppConfigService } from '../config/index.js';
import { OriginGuard } from './origin.guard.js';

function createHttpContext(
  method: string,
  headers: Record<string, string | string[] | undefined> = {},
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ method, headers }),
    }),
  } as unknown as ExecutionContext;
}

describe('OriginGuard', () => {
  const config: Pick<AppConfigService, 'appUrl'> = {
    appUrl: 'http://localhost:5173',
  };
  const guard = new OriginGuard(config as unknown as AppConfigService);

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'allows %s requests without Origin or Sec-Fetch-Site',
    (method) => {
      const ctx = createHttpContext(method, {
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      });
      expect(guard.canActivate(ctx)).toBe(true);
    },
  );

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'allows %s when Origin matches APP_URL',
    (method) => {
      const ctx = createHttpContext(method, {
        origin: 'http://localhost:5173',
        'sec-fetch-site': 'same-site',
      });
      expect(guard.canActivate(ctx)).toBe(true);
    },
  );

  it('allows writes when Sec-Fetch-Site is same-origin even without matching Origin', () => {
    const withoutOrigin = createHttpContext('POST', {
      'sec-fetch-site': 'same-origin',
    });
    const withApiOrigin = createHttpContext('POST', {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
    });

    expect(guard.canActivate(withoutOrigin)).toBe(true);
    expect(guard.canActivate(withApiOrigin)).toBe(true);
  });

  it.each([
    ['both headers absent', {}],
    ['Origin mismatch', { origin: 'https://evil.example' }],
    ['Origin null', { origin: 'null' }],
    ['Origin trailing slash', { origin: 'http://localhost:5173/' }],
    ['Sec-Fetch-Site cross-site', { 'sec-fetch-site': 'cross-site' }],
    [
      'Sec-Fetch-Site same-site without Origin',
      { 'sec-fetch-site': 'same-site' },
    ],
    ['Sec-Fetch-Site none without Origin', { 'sec-fetch-site': 'none' }],
    ['Sec-Fetch-Site uppercase', { 'sec-fetch-site': 'SAME-ORIGIN' }],
    [
      'mismatching Origin and cross-site',
      { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    ],
  ])('rejects writes with 403 UNTRUSTED_ORIGIN when %s', (_label, headers) => {
    const ctx = createHttpContext('POST', headers);
    let thrown: unknown;
    try {
      guard.canActivate(ctx);
    } catch (error: unknown) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ForbiddenException);
    expect((thrown as ForbiddenException).getStatus()).toBe(403);
    expect((thrown as ForbiddenException).getResponse()).toMatchObject({
      code: 'UNTRUSTED_ORIGIN',
    });
  });
});
