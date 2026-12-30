import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfigService } from '../config/index.js';
import { buildPinoParams } from './logging.options.js';

@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) =>
        buildPinoParams(config.logLevel),
    }),
  ],
  exports: [LoggerModule],
})
export class LoggingModule {}
