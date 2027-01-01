import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  setAuthenticatedUser,
  setOrganizationContext,
} from '../../../common/access/index.js';
import type { ProjectAccessService } from '../application/project-access.service.js';
import { AuthorizeProject } from './authorize-project.decorator.js';
import { ProjectGuard } from './project.guard.js';

class ProbeController {
  @AuthorizeProject('project.view')
  read(): string {
    return 'open';
  }
}

// Without a type for `this`, which the guard does not use.
const handler = Object.getOwnPropertyDescriptor(
  ProbeController.prototype,
  'read',
)?.value as () => string;

describe('ProjectGuard', () => {
  function prepare() {
    const check = vi.fn().mockResolvedValue({});
    const guard = new ProjectGuard(new Reflector(), {
      check,
    } as unknown as ProjectAccessService);
    const request = { params: { projectId: 'probe' } } as unknown as Request;
    setAuthenticatedUser(request, { userId: 'ana', sessionId: 'session' });
    const context = new ExecutionContextHost(
      [request],
      ProbeController,
      handler,
    );
    return { check, guard, request, context };
  }

  it('decides with the organization that its guard has set', async () => {
    const { check, guard, request, context } = prepare();
    const organization = { organizationId: 'acme', role: 'MEMBER' } as const;
    setOrganizationContext(request, organization);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).toHaveBeenCalledExactlyOnceWith({
      organization,
      projectId: 'probe',
      userId: 'ana',
      action: 'project.view',
    });
  });

  it('fails without deciding if the organization guard has not run', async () => {
    const { check, guard, context } = prepare();
    await expect(guard.canActivate(context)).rejects.toThrow(
      'the organization guard has not run',
    );
    expect(check).not.toHaveBeenCalled();
  });
});
