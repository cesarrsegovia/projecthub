export type ActivityAction = `${string}.${string}`;

export type ActivityMetadataValue =
  string | number | boolean | readonly string[];

/**
 * Simple values, or lists of texts, attached to an activity entry. Must not
 * contain personal data, because activity logs are never deleted or anonymized
 * (ADR-0002).
 */
export type ActivityMetadata = Readonly<Record<string, ActivityMetadataValue>>;

const ACTIVITY_ACTION_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

export function isValidActivityAction(
  action: string,
): action is ActivityAction {
  return ACTIVITY_ACTION_PATTERN.test(action);
}

export function assertValidActivityAction(action: string): void {
  if (!isValidActivityAction(action)) {
    throw new Error('Activity action must have the form "resource.event"');
  }
}
