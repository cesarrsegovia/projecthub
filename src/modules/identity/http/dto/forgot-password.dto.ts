import { EmailField } from '../../../../common/validation/index.js';

export class ForgotPasswordDto {
  @EmailField()
  email!: string;
}
