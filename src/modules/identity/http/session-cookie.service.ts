import { Injectable } from '@nestjs/common';
import { stringifySetCookie } from 'cookie';
import type { Request, Response } from 'express';
import { AppConfigService } from '../../../common/config/index.js';
import { isSecretToken } from '../../../common/tokens/index.js';

const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

@Injectable()
export class SessionCookieService {
  private readonly secure: boolean;
  private readonly name: string;

  constructor(config: AppConfigService) {
    this.secure = config.isProduction;
    // Browsers only accept `__Host-` with `Secure`, `Path=/` and no `Domain`.
    this.name = this.secure
      ? '__Host-projecthub_session'
      : 'projecthub_session';
  }

  /** Undefined if the cookie is missing, repeated or malformed. */
  read(request: Request): string | undefined {
    // Not `parseCookie`: it hides that a name is repeated.
    const values = (request.headers.cookie ?? '')
      .split(';')
      .map((pair) => pair.trim())
      .filter((pair) => pair.startsWith(`${this.name}=`))
      .map((pair) => pair.slice(this.name.length + 1));
    const [token] = values;
    return values.length === 1 && token !== undefined && isSecretToken(token)
      ? token
      : undefined;
  }

  write(response: Response, token: string): void {
    this.setCookie(response, token, MAX_AGE_SECONDS);
  }

  clear(response: Response): void {
    this.setCookie(response, '', 0);
  }

  private setCookie(response: Response, value: string, maxAge: number): void {
    response.setHeader(
      'Set-Cookie',
      stringifySetCookie({
        name: this.name,
        value,
        maxAge,
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: this.secure,
      }),
    );
  }
}
