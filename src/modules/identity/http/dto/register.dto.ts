import {
  DisplayNameField,
  EmailField,
} from '../../../../common/validation/index.js';
import { NewPasswordField } from './new-password.decorator.js';

export class RegisterDto {
  @EmailField()
  email!: string;

  @NewPasswordField()
  password!: string;

  @DisplayNameField('Ana')
  firstName!: string;

  @DisplayNameField('García')
  lastName!: string;
}
