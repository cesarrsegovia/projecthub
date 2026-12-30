import type { StepInput } from './step-a.js';

export function stepB(input: StepInput): string {
  return input.id;
}
