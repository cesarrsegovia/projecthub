import {
  CalendarDateField,
  DisplayNameField,
} from '../../../../common/validation/index.js';
import type { NewProject } from '../../application/projects.types.js';
import type {
  ProjectStatus,
  ProjectVisibility,
} from '../../domain/project-attributes.js';
import {
  ProjectDescriptionField,
  StatusField,
  VisibilityField,
} from './project-fields.decorators.js';

export class CreateProjectDto implements NewProject {
  @DisplayNameField('Website redesign')
  name!: string;

  @ProjectDescriptionField()
  description?: string | null;

  @VisibilityField('`PRIVATE` if it is not sent')
  visibility?: ProjectVisibility;

  @StatusField('`PLANNED` if it is not sent')
  status?: ProjectStatus;

  @CalendarDateField('2026-03-01')
  startDate?: string | null;

  @CalendarDateField('2026-06-30')
  dueDate?: string | null;
}
