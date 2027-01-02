import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Post,
  type INestApplication,
  type Type,
} from '@nestjs/common';
import { hours, minutes } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CurrentUser,
  Public,
  RateLimit,
  type AuthenticatedUser,
} from '../src/common/access/index.js';
import { PasswordHasher } from '../src/modules/identity/application/password-hasher.js';
import { createTestApp } from './support/create-test-app.js';
import {
  ANA,
  IdentityClient,
  PASSWORD,
  readToken,
  SESSION_COOKIE,
} from './support/identity-client.js';
import {
  listRoutesByAccess,
  type RoutesByAccess,
} from './support/list-routes.js';
import { useTestEnv } from './support/test-env.js';

// A new route is protected. If it is public, or a session is enough to use it,
// it must be added here on purpose (ADR-0004).
const EXPECTED_PUBLIC_ROUTES = [
  'GET /health/live',
  'GET /health/ready',
  'POST /auth/forgot-password',
  'POST /auth/login',
  'POST /auth/register',
  'POST /auth/reset-password',
  'POST /invitations/preview',
];
const EXPECTED_SESSION_ONLY_ROUTES = [
  'GET /me',
  'GET /me/deletion',
  'GET /organizations',
  'PATCH /me',
  'POST /auth/logout',
  'POST /invitations/accept',
  'POST /invitations/reject',
  'POST /me/change-password',
  'POST /me/deletion',
  'POST /organizations',
];

@Module({})
class EmptyModule {}

@Controller('test-routes')
class UnexpectedRoutesController {
  @Public()
  @Get('public')
  open(): string {
    return 'open';
  }

  // Without a session it answers the same 401 as a protected route.
  @Public()
  @Get('public-with-user')
  openWithUser(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  @Post('session')
  session(): string {
    return 'session';
  }

  // Only looks like the parameter that the organization guard reads.
  @Get('similar/:organizationIdentifier')
  similar(): string {
    return 'similar';
  }

  @Get(':organizationId/organization')
  organization(): string {
    return 'organization';
  }
}

@Module({ controllers: [UnexpectedRoutesController] })
class UnexpectedRoutesModule {}

@Controller('test-limits')
class LimitsController {
  @Public()
  @RateLimit({ email: { limit: 2, ttl: minutes(1) } })
  @Post('email')
  @HttpCode(200)
  byEmail(@Body() body: unknown): unknown {
    return body;
  }

  @RateLimit({ user: { limit: 2, ttl: minutes(1) } })
  @Post('user')
  @HttpCode(200)
  byUser(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  @Public()
  @RateLimit({ resource: { limit: 2, ttl: minutes(1) } })
  @Post('resource')
  @HttpCode(200)
  withoutResource(): string {
    return 'not limited';
  }
}

@Module({ controllers: [LimitsController] })
class LimitsModule {}

function expectOnlyExpectedRoutes(routes: RoutesByAccess): void {
  expect(routes.public.sort()).toEqual(EXPECTED_PUBLIC_ROUTES);
  expect(routes.sessionOnly.sort()).toEqual(EXPECTED_SESSION_ONLY_ROUTES);
}

describe('Access control', () => {
  useTestEnv({ TRUST_PROXY_HOPS: '1' });

  let app: INestApplication;
  let client: IdentityClient;

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });

  async function start(testModule: Type = EmptyModule): Promise<void> {
    app = await createTestApp(testModule);
    client = new IdentityClient(app);
  }

  describe('Routes', () => {
    // Swagger's own routes only exist outside production.
    async function listRoutes(testModule: Type): Promise<RoutesByAccess> {
      await start(testModule);
      const routes = await listRoutesByAccess(app);
      const isDocs = (route: string) => route.startsWith('GET /docs');
      expect(routes.public.filter(isDocs)).not.toEqual([]);
      return {
        ...routes,
        public: routes.public.filter((route) => !isDocs(route)),
      };
    }

    it('are all protected, except the expected ones', async () => {
      expectOnlyExpectedRoutes(await listRoutes(EmptyModule));
    });

    it('are detected when they are not expected', async () => {
      const routes = await listRoutes(UnexpectedRoutesModule);

      expect(routes.public).toContain('GET /test-routes/public');
      expect(routes.public).toContain('GET /test-routes/public-with-user');
      expect(routes.sessionOnly).toContain('POST /test-routes/session');
      expect(routes.sessionOnly).toContain(
        'GET /test-routes/similar/:organizationIdentifier',
      );
      expect(routes.organization).toContain(
        'GET /test-routes/:organizationId/organization',
      );
      // Each one on its own is enough to fail.
      expect(() => {
        expectOnlyExpectedRoutes({
          ...routes,
          sessionOnly: [...EXPECTED_SESSION_ONLY_ROUTES],
        });
      }).toThrow();
      expect(() => {
        expectOnlyExpectedRoutes({
          ...routes,
          public: [...EXPECTED_PUBLIC_ROUTES],
        });
      }).toThrow();
    });

    it('of health do not query the session', async () => {
      await start();
      const token = await client.register();
      const query = vi.spyOn(app.get(DataSource), 'query');
      for (const path of ['/health/live', '/health/ready']) {
        await request(client.server)
          .get(path)
          .set('Cookie', `${SESSION_COOKIE}=${token}`)
          .expect(200);
      }
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('Limits that would not work', () => {
    it('fail by resource in a route without parameters', async () => {
      await start(LimitsModule);
      await client.post('/test-limits/resource').expect(500);
    });

    it('are rejected without any limit', () => {
      for (const options of [{}, { ip: undefined }]) {
        expect(() => RateLimit(options)).toThrow(
          '@RateLimit() needs at least one limit',
        );
      }
    });
  });

  describe('Origin', () => {
    const APP = 'http://localhost:5173';
    const EVIL = 'https://evil.example';

    // Reaching the validation of the body (400) means that it was accepted.
    it.each([
      [undefined, undefined, 403],
      [APP, undefined, 400],
      [APP, 'same-site', 400],
      [APP, 'cross-site', 400],
      [EVIL, undefined, 403],
      [EVIL, 'cross-site', 403],
      [`${APP}/`, undefined, 403],
      ['null', undefined, 403],
      [undefined, 'same-origin', 400],
      ['http://localhost:3000', 'same-origin', 400],
      [undefined, 'same-site', 403],
      [undefined, 'none', 403],
    ])(
      'Origin %s with Sec-Fetch-Site %s answers %i to a public write',
      async (origin, site, status) => {
        await start();
        const call = request(client.server).post('/auth/login');
        if (origin !== undefined) {
          call.set('Origin', origin);
        }
        if (site !== undefined) {
          call.set('Sec-Fetch-Site', site);
        }
        const response = await call.send({});
        expect(response.status).toBe(status);
        expect(response.body).toMatchObject({
          code: status === 403 ? 'UNTRUSTED_ORIGIN' : 'VALIDATION_ERROR',
        });
      },
    );

    it('is checked before the session and not for reads', async () => {
      await start();
      const token = await client.register();
      const rejected = await client
        .post('/auth/logout')
        .set('Origin', EVIL)
        .expect(403);
      expect(rejected.body).toMatchObject({ code: 'UNTRUSTED_ORIGIN' });
      await client
        .post('/auth/logout', {}, token)
        .set('Origin', EVIL)
        .expect(403);

      await client
        .me(token)
        .set({ Origin: EVIL, 'Sec-Fetch-Site': 'cross-site' })
        .expect(200);
    });
  });

  describe('Cache-Control', () => {
    it('sets Cache-Control: no-store on public routes, protected routes, 404, 403 and 401', async () => {
      await start();
      const token = await client.register();

      const publicHealth = await request(client.server)
        .get('/health/live')
        .expect(200);
      expect(publicHealth.headers['cache-control']).toBe('no-store');

      const publicAuth = await client
        .post('/auth/forgot-password', { email: ANA.email })
        .expect(202);
      expect(publicAuth.headers['cache-control']).toBe('no-store');

      const protectedRoute = await client.me(token).expect(200);
      expect(protectedRoute.headers['cache-control']).toBe('no-store');

      const notFound = await request(client.server)
        .get('/missing-route')
        .expect(404);
      expect(notFound.headers['cache-control']).toBe('no-store');

      const forbidden = await request(client.server)
        .post('/auth/login')
        .set('Origin', 'https://evil.example')
        .send({})
        .expect(403);
      expect(forbidden.headers['cache-control']).toBe('no-store');

      const unauthorized = await request(client.server).get('/me').expect(401);
      expect(unauthorized.headers['cache-control']).toBe('no-store');
    });
  });

  describe('Rate limits', () => {
    async function repeat(times: number, call: () => request.Test) {
      const statuses = new Set<number>();
      for (let done = 0; done < times; done += 1) {
        statuses.add((await call()).status);
      }
      return [...statuses];
    }

    async function expectLimited(
      call: request.Test,
      maxSeconds: number,
    ): Promise<void> {
      const response = await call;
      expect(response.status).toBe(429);
      expect(response.body).toMatchObject({
        statusCode: 429,
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests',
      });
      const retryAfter = response.headers['retry-after'];
      expect(retryAfter).toMatch(/^\d+$/);
      expect(Number(retryAfter)).toBeGreaterThan(maxSeconds - 30);
      expect(Number(retryAfter)).toBeLessThanOrEqual(maxSeconds);
    }

    // Moves only the clock: the timers of the server and the pool stay real.
    function advance(milliseconds: number): void {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + milliseconds });
    }

    it('allow 20 logins per minute and IP, counting the invalid ones', async () => {
      await start();
      const login = (ip = '203.0.113.1') =>
        client.post('/auth/login').set('X-Forwarded-For', ip);

      expect(await repeat(20, login)).toEqual([400]);
      await expectLimited(login(), 60);
      await login('203.0.113.2').expect(400);

      advance(minutes(1));
      await login().expect(400);
    });

    it('allow 10 logins every 15 minutes per normalized email, from any IP and before Argon2', async () => {
      await start();
      const verify = vi.spyOn(
        app.get(PasswordHasher, { strict: false }),
        'verify',
      );
      let ip = 0;
      const login = (email = ANA.email) =>
        client.login(email).set('X-Forwarded-For', `203.0.113.${(ip += 1)}`);

      expect(await repeat(9, login)).toEqual([401]);
      await login(' ANA.Garcia@Example.com ').expect(401);
      expect(verify).toHaveBeenCalledTimes(10);

      await expectLimited(login(), 15 * 60);
      await expectLimited(login('ANA.GARCIA@example.com '), 15 * 60);
      expect(verify).toHaveBeenCalledTimes(10);
      await login('otra@example.com').expect(401);

      advance(minutes(15));
      await login().expect(401);
    });

    it('allow 10 registrations per hour and IP, before Argon2', async () => {
      await start();
      const hash = vi.spyOn(app.get(PasswordHasher, { strict: false }), 'hash');
      await client.register();
      expect(await repeat(9, () => client.post('/auth/register', ANA))).toEqual(
        [409],
      );
      expect(hash).toHaveBeenCalledTimes(10);

      await expectLimited(client.post('/auth/register', ANA), 60 * 60);
      expect(hash).toHaveBeenCalledTimes(10);
      await client.login().expect(200);
    });

    it('allow 10 reset requests per hour and IP, and 3 per normalized email', async () => {
      await start();
      const forgot = (email: string, ip = '203.0.113.1') =>
        client
          .post('/auth/forgot-password', { email })
          .set('X-Forwarded-For', ip);

      let ip = 1;
      const fromOtherIp = (email = ANA.email) =>
        forgot(email, `203.0.113.${(ip += 1)}`);
      expect(await repeat(2, () => fromOtherIp())).toEqual([202]);
      await fromOtherIp(' ANA.Garcia@Example.com ').expect(202);
      await expectLimited(fromOtherIp(), 60 * 60);
      await expectLimited(fromOtherIp('ANA.GARCIA@example.com'), 60 * 60);

      let account = 0;
      const sameIp = () => forgot(`persona${(account += 1)}@example.com`);
      expect(await repeat(10, sameIp)).toEqual([202]);
      await expectLimited(sameIp(), 60 * 60);

      advance(hours(1));
      await forgot(ANA.email).expect(202);
    });

    it('allow 10 password resets every 15 minutes per IP', async () => {
      await start();
      const reset = (ip = '203.0.113.1') =>
        client
          .post('/auth/reset-password', { token: 'x', password: PASSWORD })
          .set('X-Forwarded-For', ip);

      expect(await repeat(10, reset)).toEqual([400]);
      await expectLimited(reset(), 15 * 60);
      await reset('203.0.113.2').expect(400);

      advance(minutes(15));
      await reset().expect(400);
    });

    it('allow 5 password changes every 15 minutes per user, from any session and before Argon2', async () => {
      await start();
      const ana = await client.register();
      const sameUser = readToken(await client.login().expect(200));
      const eva = await client.register({ email: 'eva@example.com' });
      const verify = vi.spyOn(
        app.get(PasswordHasher, { strict: false }),
        'verify',
      );
      const change = (token: string) =>
        client.post(
          '/me/change-password',
          { currentPassword: 'equivocada', newPassword: PASSWORD },
          token,
        );

      expect(await repeat(5, () => change(ana))).toEqual([400]);
      expect(verify).toHaveBeenCalledTimes(5);
      await expectLimited(change(ana), 15 * 60);
      await expectLimited(change(sameUser), 15 * 60);
      expect(verify).toHaveBeenCalledTimes(5);
      await change(eva).expect(400);

      advance(minutes(15));
      await change(ana).expect(400);
    });

    it.each([
      7,
      null,
      true,
      ['ana@example.com'],
      { toLowerCase: 'x' },
      undefined,
    ])('per email ignore one that is not a text: %j', async (email) => {
      await start();
      const login = () => client.post('/auth/login', { email, password: 'x' });
      expect(await repeat(11, login)).toEqual([400]);
    });

    it('can be declared per email or per user on any route', async () => {
      await start(LimitsModule);
      const byEmail = (email: string) =>
        client.post('/test-limits/email', { email });
      expect(await repeat(2, () => byEmail('a@example.com'))).toEqual([200]);
      await expectLimited(byEmail('A@example.com'), 60);
      await byEmail('b@example.com').expect(200);

      const ana = await client.register();
      const eva = await client.register({ email: 'eva@example.com' });
      const byUser = (token: string) =>
        client.post('/test-limits/user', {}, token);
      expect(await repeat(2, () => byUser(ana))).toEqual([200]);
      await expectLimited(byUser(ana), 60);
      await byUser(eva).expect(200);
    });
  });
});
