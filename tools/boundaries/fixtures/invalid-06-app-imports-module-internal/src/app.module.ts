import { PROJECTS_SCHEMA } from './modules/projects/persistence/index.js';
import { INTERNAL_PROJECT_TABLE } from './modules/projects/persistence/project.entity.js';

export const BAD_APP_IMPORT = `${PROJECTS_SCHEMA}.${INTERNAL_PROJECT_TABLE}`;
