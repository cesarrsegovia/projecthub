export interface ActivityEntry {
  readonly action: string;
}

export function recordActivity(action: string): ActivityEntry {
  return { action };
}
