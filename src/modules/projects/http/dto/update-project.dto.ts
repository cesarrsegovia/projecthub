import {
  CalendarDateField,
  DisplayNameField,
} from '../../../../common/validation/index.js';
import type { ProjectChanges } from '../../application/projects.types.js';
import type {
  ProjectStatus,
  ProjectVisibility,
} from '../../domain/project-attributes.js';
import {
  ProjectDescriptionField,
  StatusField,
  VisibilityField,
} from './project-fields.decorators.js';

/** Only the fields that are sent change. */
export class UpdateProjectDto implements ProjectChanges {
  @DisplayNameField('Website redesign', { optional: true })
  name?: string;

  @ProjectDescriptionField()
  description?: string | null;

  @VisibilityField('Only owners and admins of the organization can change it')
  visibility?: ProjectVisibility;

  @StatusField('Informative: a completed project can still be changed')
  status?: ProjectStatus;

  @CalendarDateField('2026-03-01')
  startDate?: string | null;

  @CalendarDateField('2026-06-30')
  dueDate?: string | null;
}
