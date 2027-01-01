import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import type {
  Dashboard,
  DashboardProject,
  MyTask,
} from '../../src/modules/dashboard/application/dashboard.types.js';
import { DashboardRepository } from '../../src/modules/dashboard/persistence/dashboard.repository.js';
import type { Page } from '../../src/common/pagination/index.js';
import type { IdentityClient } from './identity-client.js';
import type { TestUser } from './organizations.js';

/** Makes the database answer that instant, until the test ends. */
export function setDatabaseClock(app: INestApplication, instant: string): void {
  vi.spyOn(
    app.get(DashboardRepository, { strict: false }),
    'readClock',
  ).mockResolvedValue(new Date(instant));
}

/** Calls the three routes. `query` is `?timeZone=...`, or nothing. */
export class DashboardClient {
  constructor(private readonly client: IdentityClient) {}

  async dashboard(
    organizationId: string,
    { token }: TestUser,
    query = '',
  ): Promise<Dashboard> {
    return (await this.read(
      `/organizations/${organizationId}/dashboard${query}`,
      token,
    )) as Dashboard;
  }

  async projects(
    organizationId: string,
    { token }: TestUser,
    query = '',
  ): Promise<Page<DashboardProject>> {
    return (await this.read(
      `/organizations/${organizationId}/dashboard/projects${query}`,
      token,
    )) as Page<DashboardProject>;
  }

  async myTasks(
    organizationId: string,
    { token }: TestUser,
    query = '',
  ): Promise<Page<MyTask>> {
    return (await this.read(
      `/organizations/${organizationId}/my-tasks${query}`,
      token,
    )) as Page<MyTask>;
  }

  private async read(path: string, token: string): Promise<unknown> {
    const response = await this.client.get(path, token);
    if (response.status !== 200) {
      throw new Error(`GET ${path}: ${response.status} ${response.text}`);
    }
    return response.body as unknown;
  }
}
