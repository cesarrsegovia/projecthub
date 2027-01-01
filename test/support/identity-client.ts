import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { parseSetCookie, type SetCookie } from 'cookie';
import request from 'supertest';
import { DEFAULT_APP_URL } from '../../src/common/config/env.validation.js';

export const SESSION_COOKIE = 'projecthub_session';
export const PASSWORD = 'cielo verde montaña rio';
export const ANA = {
  email: 'ana.garcia@example.com',
  password: PASSWORD,
  firstName: 'Ana',
  lastName: 'García',
};

export function readSetCookie(response: request.Response): SetCookie {
  const headers = response.get('Set-Cookie') ?? [];
  const [header] = headers;
  if (headers.length !== 1 || header === undefined) {
    throw new Error(`Expected one Set-Cookie, got ${headers.length}`);
  }
  return parseSetCookie(header);
}

/** The token of the session that the response starts. */
export function readToken(response: request.Response): string {
  return readSetCookie(response).value ?? '';
}

/** Calls the API as the frontend does. */
export class IdentityClient {
  readonly server: Server;

  constructor(app: INestApplication) {
    this.server = app.getHttpServer() as Server;
  }

  post(path: string, body: object = {}, token?: string): request.Test {
    return this.write('post', path, body, token);
  }

  patch(path: string, body: object = {}, token?: string): request.Test {
    return this.write('patch', path, body, token);
  }

  put(path: string, body?: object, token?: string): request.Test {
    return this.write('put', path, body, token);
  }

  delete(path: string, token?: string): request.Test {
    return this.write('delete', path, undefined, token);
  }

  get(path: string, token: string): request.Test {
    return request(this.server)
      .get(path)
      .set('Cookie', `${SESSION_COOKIE}=${token}`);
  }

  me(token: string): request.Test {
    return this.get('/me', token);
  }

  login(email = ANA.email, password = PASSWORD, token?: string): request.Test {
    return this.post('/auth/login', { email, password }, token);
  }

  /** Registers an account and returns the token of its session. */
  async register(user: object = {}): Promise<string> {
    const response = await this.post('/auth/register', { ...ANA, ...user });
    if (response.status !== 201) {
      throw new Error(`Could not register: ${response.text}`);
    }
    return readToken(response);
  }

  private write(
    method: 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body: object | undefined,
    token: string | undefined,
  ): request.Test {
    const call = request(this.server)
      [method](path)
      .set('Origin', DEFAULT_APP_URL)
      .send(body);
    return token === undefined
      ? call
      : call.set('Cookie', `${SESSION_COOKIE}=${token}`);
  }
}
