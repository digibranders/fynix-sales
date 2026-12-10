/** Which notes a salesperson sees on a lead. Every note they wrote must stay visible, whatever stage the lead is in now. Pure, so it can be tested without a page. */

/** The stages the lead has reached, followed by any other stage that still holds a note. */
export function stagesToShow(reached: string[], comments: readonly { stage: string; by: string }[]): string[] {
  const extra = comments.filter((c) => c.by !== 'sys' && !reached.includes(c.stage)).map((c) => c.stage);
  return [...reached, ...new Set(extra)];
}

/** The newest `limit` entries, and any older entry that has a note. `items` is newest first. */
export function recentActivity<T extends { notes: readonly unknown[] }>(items: readonly T[], limit: number): T[] {
  return items.filter((item, index) => index < limit || item.notes.length > 0);
}
