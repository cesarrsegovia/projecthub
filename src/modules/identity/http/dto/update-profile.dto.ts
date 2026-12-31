import { DisplayNameField } from '../../../../common/validation/index.js';

export class UpdateProfileDto {
  @DisplayNameField('Ana', { optional: true })
  firstName?: string;

  @DisplayNameField('García', { optional: true })
  lastName?: string;
}
