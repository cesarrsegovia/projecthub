import { isActiveTeamNameConflict } from '../persistence/teams.repository.js';
import { teamNameTakenException } from './team.exceptions.js';

/**
 * For the writes that can repeat the name of an unarchived team: the unique
 * index decides, also between simultaneous transactions.
 */
export async function requireFreeName<T>(write: Promise<T>): Promise<T> {
  try {
    return await write;
  } catch (error) {
    if (isActiveTeamNameConflict(error)) {
      throw teamNameTakenException();
    }
    throw error;
  }
}
