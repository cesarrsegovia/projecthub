import { formatFromB } from './cycle-b.js';

export interface CyclePayload {
  readonly label: string;
}

export function formatFromA(payload: CyclePayload): string {
  return formatFromB(payload);
}
