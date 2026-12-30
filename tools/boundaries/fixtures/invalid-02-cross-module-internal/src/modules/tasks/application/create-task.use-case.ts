import type { ProjectEntity } from '../../projects/persistence/project.entity.js';

export function describeTaskProject(project: ProjectEntity): string {
  return project.name;
}
