import { UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const JSON_TYPE = 'application/json';

/**
 * Without it, a body of another type is ignored and the request goes on as if
 * it had none: a `PATCH` answers `200` and saves nothing. A body without a type
 * is rejected too.
 *
 * It runs before the body is read, the routes and the guards, so its answer
 * only depends on the headers that were sent: it says nothing about the route,
 * the session or the access. `is()` is what the parser uses to choose what it
 * reads, so nothing is accepted here and ignored there: `+json` types are not
 * JSON for it either.
 */
export function requireJsonBody(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  // `is()` returns null without a body, but not if its length is 0. With
  // `Transfer-Encoding` the length is unknown: it counts as a body.
  const isEmpty = Number(request.headers['content-length']) === 0;
  next(
    !isEmpty && request.is(JSON_TYPE) === false
      ? new UnsupportedMediaTypeException({
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: `The body must be ${JSON_TYPE}`,
        })
      : undefined,
  );
}
