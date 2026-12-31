import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import type { Application, Request } from 'express';
import request from 'supertest';
import { vi } from 'vitest';
import { ORGANIZATION_ID_PARAM } from '../../src/common/access/index.js';
import { DEFAULT_APP_URL } from '../../src/common/config/env.validation.js';
import { SessionGuard } from '../../src/modules/identity/index.js';

export interface RoutesByAccess {
  public: string[];
  sessionOnly: string[];
  /** With `:organizationId`: they also require a membership. */
  organization: string[];
}

interface RegisteredRoute {
  path: string;
  methods: Record<string, boolean>;
}

const PARAMETER_PATTERN = /[:*]\w+/g;

function listRegisteredRoutes(app: INestApplication): RegisteredRoute[] {
  const express = app.getHttpAdapter().getInstance() as Application;
  return express.router.stack.flatMap(({ route }) =>
    route === undefined ? [] : [route as unknown as RegisteredRoute],
  );
}

/**
 * Asks Express, not the decorators, which routes exist, and calls each one
 * without a session. Only the ones that the session guard rejects are protected:
 * a public route with `@CurrentUser()` also answers `401 UNAUTHENTICATED`.
 */
export async function listRoutesByAccess(
  app: INestApplication,
): Promise<RoutesByAccess> {
  const routes: RoutesByAccess = {
    public: [],
    sessionOnly: [],
    organization: [],
  };
  const server = app.getHttpServer() as Server;
  const guard = vi.spyOn(
    app.get(SessionGuard, { strict: false }),
    'canActivate',
  );
  // Nest also registers a route for each one that a middleware applies to.
  const seen = new Set<string>();
  for (const { path, methods } of listRegisteredRoutes(app)) {
    for (const method of Object.keys(methods)) {
      // `/me/` is the same route as `/me`.
      const name = `${method.toUpperCase()} ${path.replace(/(?<=.)\/$/, '')}`;
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      // Express registers `@All()` as `_all`.
      const verb = method === '_all' ? 'post' : method;
      guard.mockClear();
      const { body } = (await request(server)
        [verb as 'get'](path.replace(PARAMETER_PATTERN, 'probe'))
        .set('Origin', DEFAULT_APP_URL)) as { body: { code?: unknown } };

      const rejectedByGuard =
        guard.mock.settledResults[0]?.type === 'rejected' &&
        body.code === 'UNAUTHENTICATED';
      // As the organization guard does it, not by the text of the path.
      const hasOrganizationId =
        guard.mock.calls[0]?.[0].switchToHttp().getRequest<Request>().params[
          ORGANIZATION_ID_PARAM
        ] !== undefined;
      if (!rejectedByGuard) {
        routes.public.push(name);
      } else if (hasOrganizationId) {
        routes.organization.push(name);
      } else {
        routes.sessionOnly.push(name);
      }
    }
  }
  guard.mockRestore();
  return routes;
}
