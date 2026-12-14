/** The stage tabs above the Assigned list. Pure, so they can be tested without a page. */

export interface StageTab {
  stage: string;
  count: number;
}

/** One tab for each stage that has leads, in the order the stages are given. The chosen one stays even at 0, so a search does not make it vanish. */
export function stageTabs(statuses: readonly string[], order: readonly string[], chosen = ''): StageTab[] {
  return order.map((stage) => ({ stage, count: statuses.filter((s) => s === stage).length })).filter((tab) => tab.count > 0 || tab.stage === chosen);
}

/** Whether a lead is listed under the chosen tab ('' is All). The lead that is open stays, so changing its stage does not swap it for another. */
export function inTab(lead: { id: string; status: string }, stage: string, openId: string | null): boolean {
  return stage === '' || lead.status === stage || lead.id === openId;
}

/** Sorts the most recently assigned lead first. The first history entry is the moment it was assigned. */
export function newestFirst(a: { name: string; history: readonly { t: number }[] }, b: { name: string; history: readonly { t: number }[] }): number {
  return (b.history[0]?.t ?? 0) - (a.history[0]?.t ?? 0) || a.name.localeCompare(b.name);
}
