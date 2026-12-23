/** The instant a calendar day starts in a time zone, e.g. 2026-12-23 in Riyadh is 2026-12-22T21:00Z. */
function startOfDay(day: string, timezone: string): Date {
  const utcMidnight = new Date(`${day}T00:00:00Z`);
  const offsetAt = (instant: Date) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(instant);
    const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    const local = Date.UTC(
      part('year'),
      part('month') - 1,
      part('day'),
      part('hour'),
      part('minute'),
      part('second'),
    );
    return local - instant.getTime();
  };
  const guess = new Date(utcMidnight.getTime() - offsetAt(utcMidnight));
  // The offset can differ at the guess itself when clocks change that day.
  return new Date(utcMidnight.getTime() - offsetAt(guess));
}

/**
 * Turns the two dates someone picked into instants, both days included, in the
 * same time zone the results are displayed in.
 */
export function dayRange(
  { from, to }: { from?: string; to?: string },
  timezone: string,
): { from?: string; to?: string } {
  const dayAfter = (day: string) => {
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString().slice(0, 10);
  };
  return {
    from: from ? startOfDay(from, timezone).toISOString() : undefined,
    to: to ? new Date(startOfDay(dayAfter(to), timezone).getTime() - 1).toISOString() : undefined,
  };
}
