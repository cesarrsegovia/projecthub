import { stepB } from './step-b.js';

export interface StepInput {
  readonly id: string;
}

export function stepA(input: StepInput): string {
  return stepB(input);
}
