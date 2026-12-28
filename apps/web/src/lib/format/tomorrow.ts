/** Tomorrow's date (YYYY-MM-DD) in the organization's time zone, for a date input's `min`. */
export function tomorrowIn(timezone: string, now = new Date()): string {
  const day = (timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  let today: string;
  try {
    today = day(timezone);
  } catch {
    today = day('UTC');
  }
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
