import { ValidationException } from '../../../common/errors/index.js';
import {
  findPasswordViolations,
  type PasswordOwner,
} from '../domain/password-policy.js';

/** Answers as the validation of the DTO, with the detail in `field`. */
export function assertValidPassword(
  password: string,
  owner: PasswordOwner,
  field = 'password',
): void {
  const constraints = findPasswordViolations(password, owner, field);
  if (constraints.length > 0) {
    throw new ValidationException([{ field, constraints }]);
  }
}
