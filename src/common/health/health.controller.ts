import { Controller, Get } from '@nestjs/common';
import {
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  type HealthCheckResult,
} from '@nestjs/terminus';
import { Public } from '../access/index.js';
import { DatabaseHealthIndicator } from './database.health-indicator.js';

@Public()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  @Get('live')
  // `configureApp` already sets `Cache-Control: no-store` on every response.
  @HealthCheck({ noCache: false })
  @ApiOperation({ summary: 'Liveness probe' })
  checkLiveness(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }

  @Get('ready')
  // Above @HealthCheck to replace the format it documents: the global filter
  // answers with the same one as every other error.
  @ApiServiceUnavailableResponse({
    description: 'The database is not available',
    schema: {
      type: 'object',
      required: ['statusCode', 'code', 'message', 'requestId'],
      properties: {
        statusCode: { type: 'integer', example: 503 },
        code: { type: 'string', example: 'SERVICE_UNAVAILABLE' },
        message: { type: 'string' },
        requestId: { type: 'string' },
      },
    },
  })
  @HealthCheck({ noCache: false })
  @ApiOperation({ summary: 'Readiness probe' })
  checkReadiness(): Promise<HealthCheckResult> {
    return this.health.check([() => this.database.check()]);
  }
}
