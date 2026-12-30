import type { BillingContract } from './modules/billing/index.js';

export function readBillingPlan(contract: BillingContract): string {
  return contract.plan;
}
