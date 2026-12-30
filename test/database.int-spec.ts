import type { Server } from 'node:http';
import {
  Controller,
  Get,
  Injectable,
  Module,
  type INestApplication,
  type NestApplicationOptions,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Logger } from 'nestjs-pino';
import request from 'supertest';
import {
  Column,
  DataSource,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  type EntityManager,
} from 'typeorm';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import {
  DatabaseModule,
  TransactionRunner,
} from '../src/common/database/index.js';
import { captureStdout } from './support/capture-stdout.js';

const PROJECT_ID = '6f1f3c52-3c0b-4b8e-9d55-0f3c8f6d2a01';
const SECRET_EMAIL = 'ana.reconocible@example.com';
const SECRET_UUID = 'valor-reconocible-7431';

@Entity('test_projects')
class TestProject {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('text')
  ownerEmail!: string;

  @Column('timestamptz')
  startedAt!: Date;
}

@Entity('test_activity')
class TestActivity {
  @PrimaryColumn('uuid')
  projectId!: string;

  @Column('text')
  actionName!: string;
}

@Entity('test_tags')
class TestTag {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  name!: string;
}

@Injectable()
class ProjectService {
  async create(manager: EntityManager): Promise<void> {
    await manager.insert(TestProject, {
      id: PROJECT_ID,
      ownerEmail: SECRET_EMAIL,
      startedAt: new Date('2026-01-31T23:30:00-03:00'),
    });
  }
}

@Injectable()
class ActivityService {
  async record(manager: EntityManager, actionName: string): Promise<void> {
    await manager.insert(TestActivity, { projectId: PROJECT_ID, actionName });
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([TestProject, TestTag])],
  providers: [ProjectService],
  exports: [ProjectService],
})
class ProjectModule {}

@Module({
  imports: [TypeOrmModule.forFeature([TestActivity])],
  providers: [ActivityService],
  exports: [ActivityService],
})
class ActivityModule {}

@Injectable()
class CreateProjectUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly projects: ProjectService,
    private readonly activity: ActivityService,
  ) {}

  execute(actionName: string): Promise<string> {
    return this.transactions.run(async (manager) => {
      await this.projects.create(manager);
      await this.activity.record(manager, actionName);
      return PROJECT_ID;
    });
  }
}

@Controller('test-database')
class DatabaseProbeController {
  constructor(private readonly dataSource: DataSource) {}

  @Get('invalid-uuid')
  async invalidUuid(): Promise<void> {
    await this.dataSource.query('SELECT $1::uuid', [SECRET_UUID]);
  }
}

@Module({
  imports: [DatabaseModule, ProjectModule, ActivityModule],
  controllers: [DatabaseProbeController],
  providers: [CreateProjectUseCase],
})
class TestFeatureModule {}

async function captureError(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the operation to fail');
}

describe('Database', () => {
  const originalEnv = { ...process.env };
  let app: INestApplication;
  let dataSource: DataSource;
  let stdout: ReturnType<typeof captureStdout>;

  beforeEach(async () => {
    stdout = captureStdout();
    process.env['NODE_ENV'] = 'test';
    process.env['LOG_LEVEL'] = 'info';
    process.env['DATABASE_URL'] = inject('databaseUrl');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, TestFeatureModule],
    }).compile();
    const options: Readonly<NestApplicationOptions> = { bufferLogs: true };
    app = moduleRef.createNestApplication(options);
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    await dataSource.query(`
      CREATE TABLE test_projects (
        id uuid PRIMARY KEY,
        owner_email text NOT NULL CONSTRAINT uq_test_owner_email UNIQUE,
        started_at timestamptz NOT NULL
      );
      CREATE TABLE test_activity (
        project_id uuid PRIMARY KEY,
        action_name text NOT NULL CHECK (action_name <> '')
      );
    `);
  });

  afterEach(async () => {
    await dataSource.query('DROP TABLE test_projects, test_activity');
    await app.close();
    stdout.restore();
    process.env = { ...originalEnv };
  });

  async function countRows(): Promise<unknown> {
    const rows: unknown = await dataSource.query(`
      SELECT (SELECT count(*)::int FROM test_projects) AS projects,
             (SELECT count(*)::int FROM test_activity) AS activity
    `);
    return rows;
  }

  it('commits the changes of two services and returns the result of the work', async () => {
    await expect(
      app.get(CreateProjectUseCase).execute('project.created'),
    ).resolves.toBe(PROJECT_ID);

    expect(await countRows()).toEqual([{ projects: 1, activity: 1 }]);
  });

  it('rolls back the first service when the second one fails', async () => {
    const error = await captureError(app.get(CreateProjectUseCase).execute(''));

    // The CHECK constraint proves that the second service reached the database.
    expect(error).toMatchObject({ code: '23514' });
    expect(await countRows()).toEqual([{ projects: 0, activity: 0 }]);
  });

  it('rejects when the work hides a database error, because nothing was saved', async () => {
    const result = captureError(
      app.get(TransactionRunner).run(async (manager) => {
        await app.get(ProjectService).create(manager);
        await captureError(app.get(ActivityService).record(manager, ''));
        return 'saved';
      }),
    );

    expect(await result).toMatchObject({ code: '25P02' });
    expect(await countRows()).toEqual([{ projects: 0, activity: 0 }]);
  });

  it('saves the rest when the failed step ran inside a savepoint', async () => {
    const result = app.get(TransactionRunner).run(async (manager) => {
      await app.get(ProjectService).create(manager);
      await captureError(
        manager.transaction((nested) =>
          app.get(ActivityService).record(nested, ''),
        ),
      );
      return 'saved';
    });

    await expect(result).resolves.toBe('saved');
    expect(await countRows()).toEqual([{ projects: 1, activity: 0 }]);
  });

  it('generates UUIDs without installing extensions when it starts', async () => {
    const { upQueries } = await dataSource.driver.createSchemaBuilder().log();
    const createTags = upQueries.find(({ query }) =>
      query.startsWith('CREATE TABLE "test_tags"'),
    );
    expect(createTags?.query).toContain('DEFAULT gen_random_uuid()');

    await dataSource.query(createTags?.query ?? '');
    try {
      const tag = await dataSource.manager.save(TestTag, { name: 'urgent' });
      expect(tag).toMatchObject({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      });
    } finally {
      await dataSource.query('DROP TABLE test_tags');
    }
    expect(await dataSource.query('SELECT extname FROM pg_extension')).toEqual([
      { extname: 'plpgsql' },
    ]);
  });

  it('maps camelCase properties to snake_case columns and keeps the instant of a date', async () => {
    await app.get(CreateProjectUseCase).execute('project.created');

    expect(
      await dataSource.query(
        `SELECT owner_email, started_at AT TIME ZONE 'UTC' = '2026-02-01 02:30:00' AS same_instant
         FROM test_projects`,
      ),
    ).toEqual([{ owner_email: SECRET_EMAIL, same_instant: true }]);
    await expect(
      dataSource.manager.findOneByOrFail(TestProject, { id: PROJECT_ID }),
    ).resolves.toMatchObject({
      ownerEmail: SECRET_EMAIL,
      startedAt: new Date('2026-02-01T02:30:00Z'),
    });
  });

  it('has no migrated column that stores a date without time zone', async () => {
    expect(
      await dataSource.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public'
           AND data_type = 'timestamp without time zone'`,
      ),
    ).toEqual([]);
  });

  it('logs real PostgreSQL errors without values, queries or parameters', async () => {
    await app.get(CreateProjectUseCase).execute('project.created');
    const errors = [
      await captureError(
        dataSource.query('SELECT $1::uuid AS probe', [SECRET_UUID]),
      ),
      await captureError(
        dataSource.manager.insert(TestProject, {
          id: '6f1f3c52-3c0b-4b8e-9d55-0f3c8f6d2a02',
          ownerEmail: SECRET_EMAIL,
          startedAt: new Date(),
        }),
      ),
    ];
    // Without these values in the originals the test would prove nothing.
    expect(String(errors[0])).toContain(SECRET_UUID);
    expect(errors[1]).toMatchObject({
      detail: expect.stringContaining(SECRET_EMAIL) as unknown,
    });

    stdout.lines.length = 0;
    const logger = app.get(Logger);
    for (const error of errors) {
      logger.error({ err: error }, 'as err', 'Test');
      logger.error('as argument', error);
      logger.error({ nested: { error } }, 'nested', 'Test');
      logger.error(
        { err: new Error('Use case failed', { cause: error }) },
        'as cause',
        'Test',
      );
    }
    await request(app.getHttpServer() as Server)
      .get('/test-database/invalid-uuid')
      .expect(500);

    const output = stdout.lines.join('\n');
    expect(output).not.toContain('reconocible');
    expect(output).not.toMatch(/SELECT|INSERT|parameters|"query"/);

    const records = stdout.lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    const asErr = records.filter((record) => record['msg'] === 'as err');
    expect(asErr.map((record) => record['err'])).toMatchObject([
      { type: 'QueryFailedError', code: '22P02' },
      {
        type: 'QueryFailedError',
        code: '23505',
        constraint: 'uq_test_owner_email',
        table: 'test_projects',
      },
    ]);
    expect(
      records.find((record) => record['msg'] === 'Unhandled exception'),
    ).toMatchObject({ err: { code: '22P02' } });
  });
});
