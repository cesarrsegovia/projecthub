import type { Server } from 'node:http';
import {
  Controller,
  Get,
  Module,
  Req,
  type INestApplication,
} from '@nestjs/common';
import type { Request } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { Public } from '../src/common/access/index.js';
import { createTestApp } from './support/create-test-app.js';
import { useTestEnv } from './support/test-env.js';

@Public()
@Controller('test-trust-proxy')
class TrustProxyProbeController {
  @Get('ip')
  readIp(@Req() req: Request): { ip: string | undefined } {
    return { ip: req.ip };
  }
}

@Module({
  controllers: [TrustProxyProbeController],
})
class TrustProxyProbeModule {}

describe('Express trust proxy configuration', () => {
  useTestEnv();

  let app: INestApplication | undefined;

  afterEach(async () => {
    if (app !== undefined) {
      await app.close();
      app = undefined;
    }
  });

  it('ignores X-Forwarded-For when TRUST_PROXY_HOPS is 0', async () => {
    process.env['TRUST_PROXY_HOPS'] = '0';
    app = await createTestApp(TrustProxyProbeModule);
    const server = app.getHttpServer() as Server;

    const directResponse = await request(server)
      .get('/test-trust-proxy/ip')
      .expect(200);

    const forwardedResponse = await request(server)
      .get('/test-trust-proxy/ip')
      .set('X-Forwarded-For', '203.0.113.10, 198.51.100.20')
      .expect(200);

    const directBody = directResponse.body as { ip: string };
    const forwardedBody = forwardedResponse.body as { ip: string };

    expect(forwardedBody.ip).toBe(directBody.ip);
    expect(forwardedBody.ip).not.toBe('203.0.113.10');
    expect(forwardedBody.ip).not.toBe('198.51.100.20');
  });

  it('uses exactly one proxy hop from X-Forwarded-For when TRUST_PROXY_HOPS is 1', async () => {
    process.env['TRUST_PROXY_HOPS'] = '1';
    app = await createTestApp(TrustProxyProbeModule);
    const server = app.getHttpServer() as Server;

    const response = await request(server)
      .get('/test-trust-proxy/ip')
      .set('X-Forwarded-For', '203.0.113.10, 198.51.100.20')
      .expect(200);

    expect(response.body).toEqual({ ip: '198.51.100.20' });
  });
});
