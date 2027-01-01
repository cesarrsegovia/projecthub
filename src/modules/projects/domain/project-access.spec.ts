import { describe, expect, it } from 'vitest';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../../../common/access/index.js';
import {
  allowsProjectAction,
  isAllowedWhenArchived,
  lockModeOf,
  PROJECT_ACCESS_LEVELS,
  PROJECT_ACTIONS,
  resolveProjectAccess,
  type ProjectAccessLevel,
  type ProjectAction,
  type ProjectWriteAction,
} from './project-access.js';
import {
  PROJECT_ROLES,
  PROJECT_VISIBILITIES,
  type ProjectRole,
  type ProjectVisibility,
} from './project-attributes.js';

type Case = [
  organizationRole: OrganizationRole,
  projectRole: ProjectRole | null,
  readsThroughTeam: boolean,
  visibility: ProjectVisibility,
];

const CASES: Case[] = ORGANIZATION_ROLES.flatMap((organizationRole) =>
  [...PROJECT_ROLES, null].flatMap((projectRole) =>
    [true, false].flatMap((readsThroughTeam) =>
      PROJECT_VISIBILITIES.map((visibility): Case => [
        organizationRole,
        projectRole,
        readsThroughTeam,
        visibility,
      ]),
    ),
  ),
);

// Without a project role: the only combinations where the rest matters.
const WITHOUT_ROLE: Record<string, ProjectAccessLevel | undefined> = {
  'PUBLIC, through a team': 'READER',
  'PUBLIC, not through a team': 'READER',
  'PRIVATE, through a team': 'READER',
  'PRIVATE, not through a team': undefined,
};

describe('resolveProjectAccess', () => {
  it('is tested with every combination', () => {
    expect(CASES).toHaveLength(4 * 4 * 2 * 2);
  });

  it.each(CASES)(
    '%s with project role %s, team %s, %s',
    (organizationRole, projectRole, readsThroughTeam, visibility) => {
      const expected =
        organizationRole === 'OWNER' || organizationRole === 'ADMIN'
          ? 'FULL'
          : (projectRole ??
            WITHOUT_ROLE[
              `${visibility}, ${readsThroughTeam ? '' : 'not '}through a team`
            ]);
      expect(
        resolveProjectAccess({
          organizationRole,
          projectRole,
          readsThroughTeam,
          visibility,
        }),
      ).toBe(expected);
    },
  );
});

// Copied by hand from docs/domain/permisos.md, in the order of its columns:
// FULL, LEAD, CONTRIBUTOR, VIEWER, READER.
const MATRIX: Record<ProjectAction, string> = {
  'project.view': 'yes yes yes yes yes',
  'comment.create': 'yes yes yes no no',
  'task.write': 'yes yes yes no no',
  'task.assign': 'yes yes yes no no',
  'task.delete': 'yes yes no no no',
  'comment.edit_own': 'yes yes yes no no',
  'comment.delete_own': 'yes yes yes no no',
  'comment.delete_any': 'yes yes no no no',
  'project.update': 'yes yes no no no',
  'participant.manage': 'yes yes no no no',
  'lead.manage': 'yes no no no no',
  'project_team.manage': 'yes yes no no no',
  'project.change_visibility': 'yes no no no no',
  'project.archive': 'yes yes no no no',
  'project.restore': 'yes no no no no',
};

describe('allowsProjectAction', () => {
  it('is tested with every action', () => {
    expect([...PROJECT_ACTIONS].sort()).toEqual(Object.keys(MATRIX).sort());
  });

  it.each(
    PROJECT_ACTIONS.flatMap((action) =>
      PROJECT_ACCESS_LEVELS.map(
        (access, column) =>
          [action, access, MATRIX[action].split(' ')[column]] as const,
      ),
    ),
  )('%s as %s: %s', (action, access, expected) => {
    expect(allowsProjectAction(access, action)).toBe(expected === 'yes');
  });
});

describe('lockModeOf', () => {
  // By hand, from ADR-0006.
  const CHANGES_THE_PROJECT: readonly ProjectAction[] = [
    'project.update',
    'participant.manage',
    'lead.manage',
    'project_team.manage',
    'project.change_visibility',
    'project.archive',
    'project.restore',
  ];

  it.each(
    PROJECT_ACTIONS.filter(
      (action): action is ProjectWriteAction => action !== 'project.view',
    ),
  )('%s', (action) => {
    expect(lockModeOf(action)).toBe(
      CHANGES_THE_PROJECT.includes(action) ? 'exclusive' : 'shared',
    );
  });
});

describe('isAllowedWhenArchived', () => {
  it('only lets the project be seen and restored', () => {
    expect(PROJECT_ACTIONS.filter(isAllowedWhenArchived)).toEqual([
      'project.view',
      'project.restore',
    ]);
  });
});
