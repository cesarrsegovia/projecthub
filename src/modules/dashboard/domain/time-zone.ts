/**
 * Abbreviations that `Intl` accepts although IANA does not have them. They are
 * ambiguous: for `Intl`, `BST` is Bangladesh and not London.
 */
const NOT_IANA_PATTERN =
  /^(?:SystemV\/.*|ACT|AET|AGT|ART|AST|BET|BST|CAT|CNT|CST|CTT|EAT|ECT|IET|IST|JST|MIT|NET|NST|PLT|PNT|PRT|PST|SST|VST)$/i;

/**
 * Whether it is the name of an IANA time zone, in upper or lower case. Offsets
 * like `+03:00`, which `Intl` also accepts, are not.
 */
export function isTimeZone(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^[a-z]/i.test(value) ||
    NOT_IANA_PATTERN.test(value)
  ) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The day, `YYYY-MM-DD`, that it is at that instant in the time zone. */
export function toCalendarDay(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  return (['year', 'month', 'day'] as const)
    .map((field) => parts.find(({ type }) => type === field)?.value ?? '')
    .join('-');
}
