import type { Category, Db } from './db.js';
import { all, inClause, insertMany, newId, one, run, tx } from './db.js';
import { HttpError, logActivity } from './domain.js';

/** The most leads one action may hand out, so that a wrong click cannot bury one person in thousands. */
export const MAX_BULK_ASSIGN = 200;

/** Which leads to hand out: the ones ticked on screen, or the next so many unassigned ones that match the filters. */
export type BulkSelection =
  | { kind: 'ids'; leadIds: string[] }
  | { kind: 'next'; count: number; where: string[]; params: (string | number)[] };

export interface BulkAssignRequest {
  workspaceId: string;
  ownerId: string;
  /** Also take leads that someone else holds in this service. Only applies to ticked leads. */
  move: boolean;
  /** Report what would happen without changing anything. */
  dryRun: boolean;
  selection: BulkSelection;
  /** The line for the activity feed, given how many leads changed hands. */
  describe?: (total: number, ownerName: string) => string;
}

export interface BulkAssignResult {
  /** Unassigned leads that go to the person. */
  assigned: number;
  /** Leads taken over from someone else. */
  moved: number;
  /** Left alone because someone else holds them. */
  taken: number;
  /** Left alone because the person already holds them. */
  theirs: number;
  /** Left alone because this service does not offer them, or their list is deactivated. */
  unavailable: number;
  /** When asking by number: how many unassigned leads match. */
  available: number | null;
}

export interface BulkAssignOutcome {
  summary: BulkAssignResult;
  /** The new claims this made (not the ones moved from someone else). */
  claimed: { id: string; leadId: string }[];
}

interface Candidate {
  lead_id: string;
  claim_id: string | null;
  owner_id: string | null;
  status: string | null;
}

/** The leads this service offers, with who holds each one in it. */
const OFFERED = `FROM leads l
   JOIN lists s ON s.id = l.list_id
   JOIN workspace_lists wl ON wl.list_id = l.list_id AND wl.workspace_id = ?
   LEFT JOIN claims c ON c.lead_id = l.id AND c.workspace_id = wl.workspace_id`;

async function pick(db: Db, workspaceId: string, selection: BulkSelection): Promise<{ candidates: Candidate[]; requested: number; available: number | null }> {
  const columns = 'SELECT l.id AS lead_id, c.id AS claim_id, c.owner_id, c.status';
  if (selection.kind === 'ids') {
    const ids = [...new Set(selection.leadIds)];
    const candidates = await all<Candidate>(db, `${columns} ${OFFERED} WHERE s.archived_at IS NULL AND l.id IN (${inClause(ids)})`, [workspaceId, ...ids]);
    return { candidates, requested: ids.length, available: null };
  }
  const where = `WHERE ${['s.archived_at IS NULL', 'c.id IS NULL', ...selection.where].join(' AND ')}`;
  const params = [workspaceId, ...selection.params];
  const total = await one<{ n: number | string }>(db, `SELECT COUNT(*) AS n ${OFFERED} ${where}`, params);
  const candidates = await all<Candidate>(db, `${columns} ${OFFERED} ${where} ORDER BY lower(l.name), l.id LIMIT ?`, [...params, selection.count]);
  return { candidates, requested: candidates.length, available: Number(total?.n ?? 0) };
}

/** Hands many leads of one service to one salesperson, all or nothing. */
export async function bulkAssign(db: Db, actorName: string, request: BulkAssignRequest): Promise<BulkAssignOutcome> {
  const { workspaceId, ownerId, selection } = request;
  return tx(db, async (db) => {
    const owner = await one<{ id: string; name: string; ws_name: string; category: Category }>(
      db,
      `SELECT u.id, u.name, w.name AS ws_name, w.category FROM users u
         JOIN workspace_members m ON m.user_id = u.id JOIN workspaces w ON w.id = m.workspace_id
        WHERE u.id = ? AND m.workspace_id = ? AND u.role = 'sales' AND u.active = 1`,
      [ownerId, workspaceId],
    );
    if (!owner) throw new HttpError(400, 'invalid_member', 'That person is not an active member of this service.');

    const { candidates, requested, available } = await pick(db, workspaceId, selection);
    const free = candidates.filter((c) => c.claim_id === null);
    const held = candidates.filter((c) => c.claim_id !== null && c.owner_id !== owner.id);
    const moving = request.move && selection.kind === 'ids' ? held : [];
    const result: BulkAssignResult = {
      assigned: free.length,
      moved: moving.length,
      taken: held.length - moving.length,
      theirs: candidates.length - free.length - held.length,
      unavailable: requested - candidates.length,
      available,
    };
    const claimed: BulkAssignOutcome['claimed'] = [];
    if (request.dryRun || free.length + moving.length === 0) return { summary: result, claimed };

    const now = Date.now();
    if (free.length > 0) {
      const rows = free.map((c) => [newId(), c.lead_id, workspaceId, owner.id, 'New', now, now]);
      // The unique (lead, service) key settles a race with a salesperson claiming the same lead at this moment.
      const inserted = await all<{ id: string; lead_id: string }>(
        db,
        `INSERT INTO claims (id, lead_id, workspace_id, owner_id, status, last_activity_at, created_at)
         VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')} ON CONFLICT (lead_id, workspace_id) DO NOTHING RETURNING id, lead_id`,
        rows.flat(),
      );
      await insertMany(db, 'claim_events', ['claim_id', 'status', 'at'], inserted.map((c) => [c.id, 'New', now]));
      await insertMany(
        db,
        'notes',
        ['claim_id', 'author_id', 'system', 'stage', 'text', 'at'],
        inserted.map((c) => [c.id, null, 1, 'New', `Assigned to ${owner.name} for ${owner.ws_name}.`, now]),
      );
      claimed.push(...inserted.map((c) => ({ id: c.id, leadId: c.lead_id })));
      result.assigned = inserted.length;
      result.taken += free.length - inserted.length;
    }
    if (moving.length > 0) {
      const claimIds = moving.map((c) => c.claim_id as string);
      await run(db, `UPDATE claims SET owner_id = ?, last_activity_at = ? WHERE id IN (${inClause(claimIds)})`, [owner.id, now, ...claimIds]);
      await insertMany(
        db,
        'notes',
        ['claim_id', 'author_id', 'system', 'stage', 'text', 'at'],
        moving.map((c) => [c.claim_id, null, 1, c.status ?? 'New', `Reassigned to ${owner.name}.`, now]),
      );
    }
    const total = result.assigned + result.moved;
    const line = request.describe?.(total, owner.name) ?? `${actorName} assigned ${total} ${total === 1 ? 'lead' : 'leads'} to ${owner.name}`;
    if (total > 0) await logActivity(db, owner.category, line, owner.ws_name);
    return { summary: result, claimed };
  });
}
