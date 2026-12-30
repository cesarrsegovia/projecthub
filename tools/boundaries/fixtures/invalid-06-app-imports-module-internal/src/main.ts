import type { InternalProjectEntity } from './modules/projects/persistence/project.entity.js';

export function badMainImport(entity: InternalProjectEntity): string {
  return entity.id;
}
