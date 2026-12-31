import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig, LogLevel, NodeEnvironment } from './env.validation.js';

@Injectable()
export class AppConfigService {
  constructor(private readonly configService: ConfigService<EnvConfig, true>) {}

  get nodeEnv(): NodeEnvironment {
    return this.configService.get('NODE_ENV', { infer: true });
  }

  get port(): number {
    return this.configService.get('PORT', { infer: true });
  }

  get logLevel(): LogLevel {
    return this.configService.get('LOG_LEVEL', { infer: true });
  }

  get databaseUrl(): string {
    return this.configService.get('DATABASE_URL', { infer: true });
  }

  get appUrl(): string {
    return this.configService.get('APP_URL', { infer: true });
  }

  get smtpUrl(): string {
    return this.configService.get('SMTP_URL', { infer: true });
  }

  get mailFrom(): string {
    return this.configService.get('MAIL_FROM', { infer: true });
  }

  get trustProxyHops(): number {
    return this.configService.get('TRUST_PROXY_HOPS', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }
}
