const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

/** The first day that a due date can be: its rank is 1. */
export const FIRST_DAY = '0001-01-01';
const LAST_DAY = '9999-12-31';

/** After the one of every day. It is also how many ranks there are. */
export const WITHOUT_DUE_DATE_RANK =
  (Date.parse(LAST_DAY) - Date.parse(FIRST_DAY)) / DAY_IN_MILLISECONDS + 2;
