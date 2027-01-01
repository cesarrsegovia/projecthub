import { DisplayNameField } from '../../../../common/validation/index.js';
import { TeamDescriptionField } from './team-description.decorator.js';

export class CreateTeamDto {
  @DisplayNameField('Backend')
  name!: string;

  @TeamDescriptionField()
  description?: string | null;
}
