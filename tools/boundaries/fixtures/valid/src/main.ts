import { setupFixtureApp } from './app.setup.js';
import type { IdentityPublicContract } from './modules/identity/index.js';

export function bootstrapFixture(user: IdentityPublicContract): boolean {
  const composition = setupFixtureApp();
  return composition.isActiveUser(user);
}
