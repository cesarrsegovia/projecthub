import { DisplayNameField } from '../../../../common/validation/index.js';

/** To create an organization or to rename it. */
export class OrganizationNameDto {
  @DisplayNameField('Acme')
  name!: string;
}
