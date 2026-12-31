import { EmailField } from './email.decorator.js';
import { NewPasswordField } from './new-password.decorator.js';
import { PersonNameField } from './person-name.decorator.js';

export class RegisterDto {
  @EmailField()
  email!: string;

  @NewPasswordField()
  password!: string;

  @PersonNameField('Ana')
  firstName!: string;

  @PersonNameField('García')
  lastName!: string;
}
