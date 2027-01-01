import { DisplayNameField } from '../../../../common/validation/index.js';
import { TeamDescriptionField } from './team-description.decorator.js';

/** Only the fields that are sent change. */
export class UpdateTeamDto {
  @DisplayNameField('Backend', { optional: true })
  name?: string;

  @TeamDescriptionField()
  description?: string | null;
}
