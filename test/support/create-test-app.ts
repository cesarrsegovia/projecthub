import type {
  INestApplication,
  NestApplicationOptions,
  Type,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';

/** The real application plus a module that only exists in the test. */
export async function createTestApp(
  testModule: Type,
): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, testModule],
  }).compile();
  const options: Readonly<NestApplicationOptions> = { bufferLogs: true };
  const app = moduleRef.createNestApplication(options);
  configureApp(app);
  await app.init();
  return app;
}
