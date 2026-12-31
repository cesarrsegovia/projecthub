export const ORGANIZATION_ROLES = [
  'OWNER',
  'ADMIN',
  'PROJECT_MANAGER',
  'MEMBER',
] as const;

export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];
