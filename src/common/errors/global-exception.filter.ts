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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function normalizeUnknownError(exception: unknown): Error {
  if (exception instanceof Error) {
    return exception;
  }
  if (typeof exception === 'string') {
    return new Error(exception);
  }
  return new Error('Non-Error value thrown');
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

    if (exception instanceof ValidationException) {
      const body: ErrorResponseBody = {
        statusCode: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: exception.details,
        requestId,
      };
      res.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    if (isMalformedJsonBodyError(exception)) {
      const body: ErrorResponseBody = {
        statusCode: HttpStatus.BAD_REQUEST,
        code: mapStatusToCode(HttpStatus.BAD_REQUEST),
        message: MALFORMED_JSON_MESSAGE,
        requestId,
      };
      res.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();

      if (statusCode === HTTP_INTERNAL_SERVER_ERROR) {
        this.logger.error(
          { err: exception, requestId },
          'Internal HTTP exception',
          GlobalExceptionFilter.name,
        );
        const body: ErrorResponseBody = {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: mapStatusToCode(HttpStatus.INTERNAL_SERVER_ERROR),
          message: 'Internal server error',
          requestId,
        };
        res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
        return;
      }

      const rawResponse = exception.getResponse();
      const extracted = this.extractHttpExceptionPayload(
        statusCode,
        rawResponse,
        exception.message,
      );
      const code = extracted.code;
      const message =
        statusCode === HTTP_NOT_FOUND
          ? sanitizeNotFoundMessage(extracted.message)
          : extracted.message;

      if (statusCode >= 500) {
        this.logger.error(
          { err: exception, requestId },
          message,
          GlobalExceptionFilter.name,
        );
      }

      const body: ErrorResponseBody = {
        statusCode,
        code,
        message,
        requestId,
      };
      res.status(statusCode).json(body);
      return;
    }

    const errorToLog = normalizeUnknownError(exception);
    this.logger.error(
      { err: errorToLog, requestId },
      'Unhandled exception',
      GlobalExceptionFilter.name,
    );

    const body: ErrorResponseBody = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: mapStatusToCode(HttpStatus.INTERNAL_SERVER_ERROR),
      message: 'Internal server error',
      requestId,
    };
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }

  private extractHttpExceptionPayload(
    statusCode: number,
    rawResponse: string | object,
    fallbackMessage: string,
  ): {
    code: string;
    message: string;
  } {
    if (typeof rawResponse === 'string') {
      return {
        code: mapStatusToCode(statusCode),
        message: rawResponse,
      };
    }

    if (isRecord(rawResponse)) {
      const explicitCode =
        typeof rawResponse['code'] === 'string' &&
        rawResponse['code'].length > 0
          ? rawResponse['code']
          : mapStatusToCode(statusCode);

      const rawMessage = rawResponse['message'];
      if (typeof rawMessage === 'string' && rawMessage.length > 0) {
        return {
          code: explicitCode,
          message: rawMessage,
        };
      }

      return {
        code: explicitCode,
        message: fallbackMessage,
      };
    }

    return {
      code: mapStatusToCode(statusCode),
      message: fallbackMessage,
    };
  }
}
