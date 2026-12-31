import { describe, expect, it } from 'vitest';
import { canManageRole } from './manageable-roles.js';

describe('canManageRole', () => {
  it.each([
    ['OWNER', 'OWNER', true],
    ['OWNER', 'ADMIN', true],
    ['OWNER', 'PROJECT_MANAGER', true],
    ['OWNER', 'MEMBER', true],
    ['ADMIN', 'OWNER', false],
    ['ADMIN', 'ADMIN', false],
    ['ADMIN', 'PROJECT_MANAGER', true],
    ['ADMIN', 'MEMBER', true],
    ['PROJECT_MANAGER', 'OWNER', false],
    ['PROJECT_MANAGER', 'ADMIN', false],
    ['PROJECT_MANAGER', 'PROJECT_MANAGER', false],
    ['PROJECT_MANAGER', 'MEMBER', false],
    ['MEMBER', 'OWNER', false],
    ['MEMBER', 'ADMIN', false],
    ['MEMBER', 'PROJECT_MANAGER', false],
    ['MEMBER', 'MEMBER', false],
  ] as const)('%s managing %s: %s', (actorRole, role, expected) => {
    expect(canManageRole(actorRole, role)).toBe(expected);
  });
});
