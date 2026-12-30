import type { CyclePayload } from './cycle-a.js';

export function formatFromB(payload: CyclePayload): string {
  return payload.label;
}
