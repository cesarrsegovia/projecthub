import { Module } from '@nestjs/common';
import { GlobalExceptionFilter } from './global-exception.filter.js';

@Module({
  providers: [GlobalExceptionFilter],
  exports: [GlobalExceptionFilter],
})
export class ErrorsModule {}
