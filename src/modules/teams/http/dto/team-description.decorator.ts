import { DescriptionField } from '../../../../common/validation/index.js';

export const DESCRIPTION_MAX_LENGTH = 2000;

export function TeamDescriptionField(): PropertyDecorator {
  return DescriptionField('Keeps the API running', {
    maxLength: DESCRIPTION_MAX_LENGTH,
  });
}
