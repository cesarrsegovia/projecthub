import type { INestApplication, MiddlewareConsumer } from '@nestjs/common';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import type { LogLevel } from '../config/index.js';
import { REDACTED_HEADER_PATHS, resolveRequestId } from './request-id.js';
import {
  serializeError,
  serializeRequest,
  serializeResponse,
  writeSafeLog,
} from './serializers.js';

export function buildLoggerOptions(logLevel: LogLevel): Options {
  return {
    level: logLevel,
    stream: process.stdout,
    genReqId: (req, res) => resolveRequestId(req, res),
    wrapSerializers: false,
    serializers: {
      req: serializeRequest,
      res: serializeResponse,
      err: serializeError,
    },
    hooks: {
      logMethod(args, method) {
        writeSafeLog(args, (safeArgs) => {
          (method as (this: unknown, ...fnArgs: unknown[]) => void).apply(
            this,
            safeArgs,
          );
        });
      },
    },
    redact: {
      paths: REDACTED_HEADER_PATHS,
      censor: '[REDACTED]',
    },
  };
}

export function buildPinoParams(logLevel: LogLevel): Params {
  return {
    pinoHttp: buildLoggerOptions(logLevel),
    forRoutes: [],
  };
}

export function registerHttpLogging(app: INestApplication): void {
  const loggerModule = app.get(LoggerModule);
  const consumer: MiddlewareConsumer = {
    apply: (...middlewares) => {
      const proxy = {
        exclude: () => proxy,
        forRoutes: () => {
          for (const middleware of middlewares) {
            app.use(middleware);
          }
          return consumer;
        },
      };
      return proxy;
    },
  };
  loggerModule.configure(consumer);
}
