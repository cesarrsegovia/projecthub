import { describe, expect, it } from 'vitest';
import { SnakeCaseNamingStrategy } from './snake-case.naming-strategy.js';

describe('SnakeCaseNamingStrategy', () => {
  const strategy = new SnakeCaseNamingStrategy();

  it.each([
    ['id', 'id'],
    ['createdAt', 'created_at'],
    ['createdByUserId', 'created_by_user_id'],
    ['avatarURL', 'avatar_url'],
  ])('maps the property %s to the column %s', (property, column) => {
    expect(strategy.columnName(property, undefined, [])).toBe(column);
  });

  it('keeps an explicit column name', () => {
    expect(strategy.columnName('createdAt', 'creation_date', [])).toBe(
      'creation_date',
    );
  });

  it('prefixes the columns of embedded objects', () => {
    expect(
      strategy.columnName('postalCode', undefined, ['billingAddress']),
    ).toBe('billing_address_postal_code');
    expect(strategy.columnName('postalCode', 'zip', ['billingAddress'])).toBe(
      'billing_address_zip',
    );
  });

  it('names foreign key and join table columns', () => {
    expect(strategy.joinColumnName('invitedBy', 'id')).toBe('invited_by_id');
    expect(strategy.joinTableColumnName('project_teams', 'teamId')).toBe(
      'project_teams_team_id',
    );
    expect(
      strategy.joinTableInverseColumnName('project_teams', 'teamId', 'id'),
    ).toBe('project_teams_id');
  });
});
