import type { AppSetupContract } from '../app.setup.js';

export function badCommonRootImport(setup: AppSetupContract): boolean {
  return setup.ready;
}
