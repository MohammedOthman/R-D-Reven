/**
 * Date-only fields are stored as midnight UTC of the calendar day, so "today"
 * has to be expressed the same way: the organization's own calendar date, at
 * midnight UTC. Work due today is not overdue until that day has ended there.
 */
export function startOfToday(now: Date, timezone: string): Date {
  const dayIn = (timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  let today: string;
  try {
    today = dayIn(timezone);
  } catch {
    // A zone saved before the settings endpoint checked it. The dashboard is
    // the home page, so an unreadable setting must not take it down.
    today = dayIn('UTC');
  }
  return new Date(`${today}T00:00:00.000Z`);
}

/** For a clearable date field: `null` clears it, `undefined` leaves it alone. */
export const toDate = (value: string | null | undefined) =>
  value ? new Date(value) : (value as null | undefined);
