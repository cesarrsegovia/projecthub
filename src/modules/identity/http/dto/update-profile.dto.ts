import { PersonNameField } from './person-name.decorator.js';

export class UpdateProfileDto {
  @PersonNameField('Ana', { optional: true })
  firstName?: string;

  @PersonNameField('García', { optional: true })
  lastName?: string;
}
