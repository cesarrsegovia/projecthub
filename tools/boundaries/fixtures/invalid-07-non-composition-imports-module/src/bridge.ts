import type { IdentityContract } from './modules/identity/index.js';

export function forbiddenBridgeImport(user: IdentityContract): string {
  return user.id;
}
