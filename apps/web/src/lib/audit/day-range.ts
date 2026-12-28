const MINUTE = 60_000;

/** The time zone's distance from UTC at an instant, in milliseconds. */
function offsetAt(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const local = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
  );
  return local - Math.floor(instant.getTime() / MINUTE) * MINUTE;
}

/**
 * The instant a calendar day starts in a time zone, e.g. 2026-12-23 in Riyadh
 * is 2026-12-22T21:00Z. Clocks can change at midnight itself, so both offsets
 * around it are tried and the earliest instant that is really on that day wins.
 */
function startOfDay(day: string, timezone: string): Date {
  const midnight = new Date(`${day}T00:00:00Z`).getTime();
  const guess = midnight - offsetAt(new Date(midnight), timezone);
  const other = midnight - offsetAt(new Date(guess), timezone);
  const start = [guess, other]
    .sort((a, b) => a - b)
    .find((instant) => instant + offsetAt(new Date(instant), timezone) >= midnight);
  return new Date(start ?? guess);
}

/** A zone saved before the API checked it must not break the search: read it as UTC, like the dates on screen. */
function readableTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone;
  } catch {
    return 'UTC';
  }
}

/**
 * Turns the two dates someone picked into instants, both days included, in the
 * same time zone the results are displayed in.
 */
export function dayRange(
  { from, to }: { from?: string; to?: string },
  organizationTimezone: string,
): { from?: string; to?: string } {
  const timezone = readableTimezone(organizationTimezone);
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
