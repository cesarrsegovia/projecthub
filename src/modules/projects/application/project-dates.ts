import { ValidationException } from '../../../common/errors/index.js';
import type { EditableProject } from './projects.types.js';

/** Receives the dates as they would be saved, not only the ones sent. */
export function assertDatesInOrder({
  startDate,
  dueDate,
}: Pick<EditableProject, 'startDate' | 'dueDate'>): void {
  // `YYYY-MM-DD` sorts as a text.
  if (startDate !== null && dueDate !== null && dueDate < startDate) {
    throw new ValidationException([
      {
        field: 'dueDate',
        constraints: ['dueDate must not be before startDate'],
      },
    ]);
  }
}
