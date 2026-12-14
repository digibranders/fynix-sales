/** Calls and updates on a salesperson's leads within a period. Pure, so it can be tested without a page. */

export interface CallSource {
  /** When Call was tapped, oldest first. */
  calls?: readonly number[];
  /** Stage changes, oldest first. The first entry is the lead being assigned. */
  history: readonly { s: string; t: number }[];
  comments: readonly { by: string; at: number; text: string; stage: string }[];
}

export interface LeadWork {
  calls: number;
  /** The person's latest note in the period, or ''. */
  note: string;
  /** A stage change or a note of theirs in the period. */
  updated: boolean;
}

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

/** What `userId` did on a lead in the window, or null when nothing was. Assigning a lead is not counted. */
export function workIn(claim: CallSource, userId: string, since: number, until: number): LeadWork | null {
  const inside = (t: number): boolean => t >= since && t < until;
  const calls = (claim.calls ?? []).filter(inside).length;
  const moved = claim.history.some((h, i) => i > 0 && inside(h.t));
  const notes = claim.comments.filter((c) => c.by === userId && inside(c.at));
  const updated = moved || notes.length > 0;
  if (!updated && calls === 0) return null;
  return { calls, note: notes[notes.length - 1]?.text ?? '', updated };
}

/** What the control above the Assigned list shows: the current day, week or month, or one chosen day. */
export type CallView = 'today' | 'week' | 'month' | 'date';

/** `date` is a day inside an earlier week or month, or the chosen day; '' for the current one. */
export interface CallChoice {
  view: CallView;
  date: string;
}

export function dayKey(d: Date): string {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

const mondayOf = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
const firstOfMonth = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), 1);

/** The window a choice covers: today, this week or month so far, an earlier whole week or month, or one day. */
export function callRange(view: CallView, date: string, now: Date = new Date()): { since: number; until: number } {
  if (view === 'today') return periodRange('today', '', '', now);
  if (view === 'date') return periodRange('custom', date, date, now);
  const chosen = parseDay(date);
  if (!chosen) return periodRange(view, '', '', now);
  const first = view === 'week' ? mondayOf(chosen) : firstOfMonth(chosen);
  const end = view === 'week'
    ? new Date(first.getFullYear(), first.getMonth(), first.getDate() + 7)
    : new Date(first.getFullYear(), first.getMonth() + 1, 1);
  return { since: first.getTime(), until: end.getTime() };
}

/** One step back (-1) or forward (1): a day, a week or a month. It never goes past the current one. */
export function stepCalls(view: CallView, date: string, dir: number, now: Date = new Date()): CallChoice {
  const today = dayStart(now);
  const from = parseDay(date) ?? today;
  if (view === 'week' || view === 'month') {
    const next = view === 'week'
      ? new Date(mondayOf(from).getFullYear(), mondayOf(from).getMonth(), mondayOf(from).getDate() + 7 * dir)
      : new Date(from.getFullYear(), from.getMonth() + dir, 1);
    const current = view === 'week' ? mondayOf(today) : firstOfMonth(today);
    return { view, date: next < current ? dayKey(next) : '' };
  }
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + dir);
  return next < today ? { view: 'date', date: dayKey(next) } : { view: 'today', date: '' };
}

/** Whether there is nothing later to step to. */
export function atLatest(view: CallView, date: string): boolean {
  return view === 'today' || date === '';
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const shortDate = (d: Date): string => d.getDate() + ' ' + (MONTH_NAMES[d.getMonth()] ?? '').slice(0, 3);

/** The chosen period in words, as the manager page shows it. */
export function callsNote(view: CallView, date: string, now: Date = new Date()): string {
  const { since, until } = callRange(view, date, now);
  const first = new Date(since);
  const last = new Date(until - 1);
  if (view === 'month') return MONTH_NAMES[first.getMonth()] + ' ' + first.getFullYear();
  if (view === 'week') return shortDate(first) + ' to ' + shortDate(last);
  return WEEKDAYS[first.getDay()] + ' ' + shortDate(first);
}
