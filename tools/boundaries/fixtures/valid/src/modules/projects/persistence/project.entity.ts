import type { EntityManager } from 'typeorm';
import { DEFAULT_DATABASE_CONFIG } from '../../../common/database/index.js';

export interface ProjectEntity {
  readonly id: string;
  readonly name: string;
  readonly schema: string;
}

export function saveProjectRow(
  _manager: EntityManager | null,
  name: string,
): ProjectEntity {
  return {
    id: 'proj-1',
    name,
    schema: DEFAULT_DATABASE_CONFIG.schema,
  };
}
