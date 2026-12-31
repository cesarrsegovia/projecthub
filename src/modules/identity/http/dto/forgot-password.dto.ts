import { EmailField } from './email.decorator.js';

export class ForgotPasswordDto {
  @EmailField()
  email!: string;
}
