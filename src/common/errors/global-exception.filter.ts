import {
  Catch,
  HttpException,
  HttpStatus,
  Injectable,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Logger } from 'nestjs-pino';
import {
  MALFORMED_JSON_MESSAGE,
  isMalformedJsonBodyError,
  resolveRequestId,
  stripQueryString,
} from '../logging/index.js';
import type { ErrorResponseBody } from './error-response.types.js';
import { ValidationException } from './validation.exception.js';

const HTTP_NOT_FOUND: number = HttpStatus.NOT_FOUND;
const HTTP_INTERNAL_SERVER_ERROR: number = HttpStatus.INTERNAL_SERVER_ERROR;
const ROUTE_NOT_FOUND_MESSAGE_PATTERN =
  /^Cannot ([A-Z]+) ((?:\/|https?:\/\/)[\s\S]*)$/;
const SERVER_HTTP_EXCEPTION_LOG_MESSAGE = 'Internal HTTP exception';
const UNHANDLED_EXCEPTION_LOG_MESSAGE = 'Unhandled exception';
const DEFAULT_SERVER_ERROR_MESSAGE = 'Server error';
const SERVER_ERROR_MESSAGES: ReadonlyMap<number, string> = new Map([
  [HttpStatus.INTERNAL_SERVER_ERROR, 'Internal server error'],
  [HttpStatus.BAD_GATEWAY, 'Bad gateway'],
  [HttpStatus.SERVICE_UNAVAILABLE, 'Service unavailable'],
  [HttpStatus.GATEWAY_TIMEOUT, 'Gateway timeout'],
]);

type ErrorDescription = Omit<ErrorResponseBody, 'requestId'>;

function mapServerErrorMessage(statusCode: number): string {
  return SERVER_ERROR_MESSAGES.get(statusCode) ?? DEFAULT_SERVER_ERROR_MESSAGE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function sanitizeNotFoundMessage(message: string): string {
  const match = ROUTE_NOT_FOUND_MESSAGE_PATTERN.exec(message);
  if (!match?.[1] || !match[2]) {
    return message;
  }
  return `Cannot ${match[1]} ${stripQueryString(match[2])}`;
}

function mapStatusToCode(statusCode: number): string {
  const enumName = HttpStatus[statusCode];
  return typeof enumName === 'string' ? enumName : 'HTTP_ERROR';
}

function describeStatus(statusCode: number, message: string): ErrorDescription {
  return { statusCode, code: mapStatusToCode(statusCode), message };
}

function normalizeUnknownError(exception: unknown): Error {
  if (exception instanceof Error) {
    return exception;
  }
  if (typeof exception === 'string') {
    return new Error(exception);
  }
  return new Error('Non-Error value thrown');
}

function describeHttpException(exception: HttpException): ErrorDescription {
  const statusCode = exception.getStatus();
  const response: unknown = exception.getResponse();
  const payload = isRecord(response) ? response : { message: response };
  const code = isNonEmptyString(payload['code'])
    ? payload['code']
    : mapStatusToCode(statusCode);

  if (statusCode >= HTTP_INTERNAL_SERVER_ERROR) {
    return { statusCode, code, message: mapServerErrorMessage(statusCode) };
  }

  const message = isNonEmptyString(payload['message'])
    ? payload['message']
    : exception.message;
  return {
    statusCode,
    code,
    message:
      statusCode === HTTP_NOT_FOUND
        ? sanitizeNotFoundMessage(message)
        : message,
    ...(exception instanceof ValidationException
      ? { details: exception.details }
      : {}),
  };
}

function describeException(exception: unknown): ErrorDescription {
  // Before HttpException: Nest wraps this error in one that quotes the body.
  if (isMalformedJsonBodyError(exception)) {
    return describeStatus(HttpStatus.BAD_REQUEST, MALFORMED_JSON_MESSAGE);
  }
  if (exception instanceof HttpException) {
    return describeHttpException(exception);
  }
  return describeStatus(
    HttpStatus.INTERNAL_SERVER_ERROR,
    mapServerErrorMessage(HttpStatus.INTERNAL_SERVER_ERROR),
  );
}

@Catch()
@Injectable()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();
    const requestId = resolveRequestId(req, res);
    const description = describeException(exception);

    if (description.statusCode >= HTTP_INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { err: normalizeUnknownError(exception), requestId },
        exception instanceof HttpException
          ? SERVER_HTTP_EXCEPTION_LOG_MESSAGE
          : UNHANDLED_EXCEPTION_LOG_MESSAGE,
        GlobalExceptionFilter.name,
      );
    }

    const body: ErrorResponseBody = { ...description, requestId };
    res.status(description.statusCode).json(body);
  }
}
