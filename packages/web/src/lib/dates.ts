/** Dates are stored as yyyy-mm-dd in the competition's own time zone (India by default). */
export function todayIn(timeZone = 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function competitionStatus(start: string, end: string, timeZone?: string): 'live' | 'upcoming' | 'finished' {
  const t = todayIn(timeZone);
  if (t < start) return 'upcoming';
  if (t > (end || start)) return 'finished';
  return 'live';
}

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

export const dayOf = (iso: string) => fmt(iso, { day: 'numeric' });
export const monthOf = (iso: string) => fmt(iso, { month: 'short' });

export function dateRange(start: string, end?: string): string {
  if (!start) return '';
  if (!end || end === start) return fmt(start, { day: 'numeric', month: 'long', year: 'numeric' });
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return sameMonth
    ? `${fmt(start, { day: 'numeric' })}–${fmt(end, { day: 'numeric', month: 'long', year: 'numeric' })}`
    : `${fmt(start, { day: 'numeric', month: 'short' })} – ${fmt(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
