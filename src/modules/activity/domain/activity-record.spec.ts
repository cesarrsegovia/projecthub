import { describe, expect, it } from 'vitest';
import {
  assertValidActivityAction,
  isValidActivityAction,
} from './activity-record.js';

describe('Activity record domain rules', () => {
  it.each([
    'organization.created',
    'organization.updated',
    'member.role_changed',
    'invitation.resent',
    'task_comment.deleted',
    'team2.item_1',
  ])('accepts valid "resource.event" action %s', (action) => {
    expect(isValidActivityAction(action)).toBe(true);
    expect(() => {
      assertValidActivityAction(action);
    }).not.toThrow();
  });

  it.each([
    '',
    'created',
    'organization.',
    '.created',
    'organization.member.added',
    'Organization.created',
    'organization.Created',
    'organization. created',
    '1org.created',
    'organization.1created',
    'org-name.created',
  ])('rejects malformed action %j', (action) => {
    expect(isValidActivityAction(action)).toBe(false);
    expect(() => {
      assertValidActivityAction(action);
    }).toThrow('Activity action must have the form "resource.event"');
  });
});
