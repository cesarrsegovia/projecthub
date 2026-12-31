import { createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { getAuthenticatedUser } from './authenticated-user.js';

/** The `AuthenticatedUser` of the request. Only for routes without `@Public()`. */
export const CurrentUser = createParamDecorator((_data: unknown, context) =>
  getAuthenticatedUser(context.switchToHttp().getRequest<Request>()),
);
