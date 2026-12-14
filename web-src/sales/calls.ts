/** The date windows behind the KPI period buttons. Pure, so it can be tested without a page. */

export type Period = 'today' | 'week' | 'month' | 'custom';

const dayStart = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Local midnight of a YYYY-MM-DD date, or null when it is not a finished, sensible date. */
function parseDay(key: string): Date | null {
  const m = /^(20\d\d)-(\d\d)-(\d\d)$/.exec(key);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** The window a period covers, from `since` up to but not including `until`. Weeks start on Monday. */
export function periodRange(period: Period, from: string, to: string, now: Date = new Date()): { since: number; until: number } {
  const today = dayStart(now);
  let first = today;
  let last = today;
  if (period === 'week') first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  if (period === 'month') first = new Date(today.getFullYear(), today.getMonth(), 1);
  if (period === 'custom') {
    const a = parseDay(from) ?? today;
    const b = parseDay(to) ?? today;
    [first, last] = a <= b ? [a, b] : [b, a];
  }
  return { since: first.getTime(), until: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime() };
}
