import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import type { SessionUser } from '../auth.js';
import type { Category, Db } from '../db.js';
import { all, newId, one, run, tx } from '../db.js';
import {
  HttpError,
  STAGES,
  claimDto,
  claimDtos,
  initials,
  isDateKey,
  logActivity,
} from '../domain.js';
import { loadOwnCoupons } from '../coupons.js';
import { syncInvalidContacts } from '../invalidcontacts.js';
import { buildReport, currentMonth, monthRange, shiftMonth, totalsOf } from './reports.js';
import { DETAILS, loadSalesLeads, openCounts, openFacets, openPage } from '../openleads.js';
import type { Detail } from '../openleads.js';
import { bulkAssign } from '../bulkassign.js';

interface WorkspaceRow {
  id: string;
  key: string;
  name: string;
  icon: string;
  color: string;
}

const claimBody = z.object({ leadId: z.string().min(1).max(64), workspaceId: z.string().min(1).max(80) });
/** The most leads a salesperson can take in one go, so the open pool is not swept up by one tap. */
const MAX_BULK_CLAIM = 50;
/** The same words sent again for the same stage within this time are a retry of one note, not a second note. */
const REPEAT_NOTE_MS = 10 * 60_000;
const REPEAT_CALL_MS = 60_000;
const bulkClaimBody = z.object({ workspaceId: z.string().min(1).max(80), leadIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_BULK_CLAIM) });
/** A comma-separated list of contact details; anything unknown is ignored. */
const details = z
  .string()
  .max(40)
  .default('')
  .transform((v) => v.split(',').filter((x): x is Detail => (DETAILS as string[]).includes(x)));
const openLeadsQuery = z.object({
  service: z.string().min(1).max(80),
  q: z.string().max(100).default(''),
  state: z.string().max(60).default(''),
  city: z.string().max(80).default(''),
  group: z.coerce.number().int().min(0).max(200).optional(),
  need: details,
  without: details,
  page: z.coerce.number().int().min(0).max(100_000).default(0),
});
const patchBody = z
  .object({
    status: z.enum(STAGES).optional(),
    next: z.union([z.string(), z.null()]).optional(),
  })
  .refine((value) => value.status !== undefined || value.next !== undefined, 'Nothing to change.');
const noteBody = z.object({
  text: z.string().trim().min(1, 'Write a note first.').max(2000),
  stage: z.enum(STAGES),
});
const editNoteBody = z.object({ text: z.string().trim().min(1, 'Write a note first.').max(2000) });
const readBody = z.object({ keys: z.array(z.string().min(1).max(200)).max(300) });
const reportQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-11.').optional() });

function salesUser(request: FastifyRequest): SessionUser & { category: Category } {
  const user = request.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Please sign in.');
  if (user.role !== 'sales' || !user.category) throw new HttpError(403, 'forbidden', 'This area is for the sales team.');
  if (user.mustChangePassword) throw new HttpError(403, 'password_change_required', 'Change your password first.');
  return { ...user, category: user.category };
}

async function ownedClaim(db: Db, claimId: string, userId: string): Promise<{ id: string; lead_id: string; workspace_id: string; status: string }> {
  const claim = await one<{ id: string; lead_id: string; workspace_id: string; owner_id: string; status: string }>(
    db,
    'SELECT id, lead_id, workspace_id, owner_id, status FROM claims WHERE id = ?',
    [claimId],
  );
  if (!claim || claim.owner_id !== userId) throw new HttpError(404, 'not_found', 'That lead is not yours any more.');
  return claim;
}

export function registerSalesRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/sales/bootstrap', async (request) => {
    const user = salesUser(request);
    const workspaces = await all<WorkspaceRow>(
      db,
      `SELECT w.id, w.key, w.name, w.icon, w.color
         FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id
        WHERE m.user_id = ? ORDER BY w.position, w.name`,
      [user.id],
    );
    const workspaceIds = workspaces.map((w) => w.id);
    // Only the leads this person is working on come with the page; open ones are fetched a screenful at a time.
    const claimed = await all<{ lead_id: string }>(
      db,
      `SELECT DISTINCT c.lead_id FROM claims c JOIN workspace_members m ON m.workspace_id = c.workspace_id AND m.user_id = c.owner_id WHERE c.owner_id = ?`,
      [user.id],
    );
    const leads = await loadSalesLeads(db, user.id, workspaceIds, claimed.map((c) => c.lead_id));

    const notices = (await all<{ id: string; workspace_id: string; title: string; sub: string; at: number }>(
      db,
      'SELECT id, workspace_id, title, sub, at FROM notices WHERE user_id = ? ORDER BY at DESC LIMIT 30',
      [user.id],
    )).map((n) => ({ id: `n:${n.id}`, kind: 'info', title: n.title, sub: n.sub, svc: n.workspace_id, tab: 'info', at: n.at }));
    /* Messages from the superadmin for this person's category (or both), from the day they joined. */
    const messages = (await all<{ id: string; subject: string; body: string; created_at: number }>(
      db,
      `SELECT a.id, a.subject, a.body, a.created_at FROM announcements a
        WHERE (a.audience = 'both' OR a.audience = ?) AND a.created_at >= (SELECT created_at FROM users WHERE id = ?)
        ORDER BY a.created_at DESC LIMIT 30`,
      [user.category ?? '', user.id],
    )).map((m) => ({ id: `a:${m.id}`, subject: m.subject, body: m.body, at: Number(m.created_at) }));
    const reads = (await all<{ key: string }>(db, 'SELECT key FROM notification_reads WHERE user_id = ?', [user.id])).map((r) => r.key);
    const targets: Record<string, number> = {};
    for (const row of await all<{ metric: string; value: number }>(db, 'SELECT metric, value FROM kpi_targets WHERE category = ?', [user.category])) {
      targets[row.metric] = row.value;
    }

    return {
      me: { id: user.id, name: user.name, ini: initials(user.name), email: user.email, category: user.category },
      category: user.category,
      workspaces,
      leads,
      openCounts: await openCounts(db, workspaceIds),
      notices,
      messages,
      reads,
      targets,
      coupons: await loadOwnCoupons(db, user.id),
    };
  });

  /** The services this salesperson works in; the one asked for must be among them. */
  async function memberOf(userId: string, service: string): Promise<string[]> {
    const ids = (await all<{ workspace_id: string }>(db, 'SELECT workspace_id FROM workspace_members WHERE user_id = ?', [userId])).map((m) => m.workspace_id);
    if (!ids.includes(service)) throw new HttpError(404, 'not_found', 'You do not work in that service.');
    return ids;
  }

  app.get('/api/sales/leads', async (request) => {
    const user = salesUser(request);
    const query = openLeadsQuery.parse(request.query);
    const ids = await memberOf(user.id, query.service);
    return openPage(db, user.id, ids, query.service, { q: query.q, state: query.state, city: query.city, group: query.group ?? null, need: query.need, without: query.without, page: query.page });
  });

  app.get('/api/sales/leads/facets', async (request) => {
    const user = salesUser(request);
    const { service } = openLeadsQuery.parse(request.query);
    await memberOf(user.id, service);
    return openFacets(db, service);
  });

  /** The signed-in salesperson's own numbers for a month, per service, plus the last six months. */
  app.get('/api/sales/report', async (request) => {
    const user = salesUser(request);
    const q = reportQuery.parse(request.query);
    const month = q.month ?? currentMonth();
    const range = monthRange(month);
    const rows = await buildReport(db, range.start, range.end, undefined, user.id);
    const history = await Promise.all(
      Array.from({ length: 6 }, async (_, back) => {
        const m = shiftMonth(currentMonth(), back);
        const r = monthRange(m);
        return { month: m, label: r.label, ...totalsOf(await buildReport(db, r.start, r.end, undefined, user.id)) };
      }),
    );
    return {
      month,
      label: range.label,
      services: rows.map(({ category: _category, person: _person, ...rest }) => rest),
      totals: totalsOf(rows),
      history,
    };
  });

  app.post('/api/sales/claims', async (request, reply) => {
    const user = salesUser(request);
    const body = claimBody.parse(request.body);
    const result = await tx(db, async (db) => {
      const allowed = await one<{ name: string; category: Category; lead_name: string }>(
        db,
        `SELECT w.name, w.category, l.name AS lead_name
           FROM workspace_members m
           JOIN workspaces w ON w.id = m.workspace_id
           JOIN workspace_lists wl ON wl.workspace_id = w.id
           JOIN leads l ON l.list_id = wl.list_id
           JOIN lists s ON s.id = l.list_id
          WHERE m.user_id = ? AND w.id = ? AND l.id = ? AND s.archived_at IS NULL`,
        [user.id, body.workspaceId, body.leadId],
      );
      if (!allowed) throw new HttpError(404, 'not_found', 'That store is not available in this service.');
      const id = newId();
      const now = Date.now();
      // The unique (lead, service) key decides a race: only one of two simultaneous claims gets a row back.
      const inserted = await all<{ id: string }>(
        db,
        `INSERT INTO claims (id, lead_id, workspace_id, owner_id, status, last_activity_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (lead_id, workspace_id) DO NOTHING RETURNING id`,
        [id, body.leadId, body.workspaceId, user.id, 'New', now, now],
      );
      if (inserted.length === 0) throw new HttpError(409, 'already_claimed', 'That store was just claimed by someone else.');
      await run(db, 'INSERT INTO claim_events (claim_id, status, at) VALUES (?, ?, ?)', [id, 'New', now]);
      await run(db, "INSERT INTO notes (claim_id, author_id, system, stage, text, at) VALUES (?, NULL, 1, 'New', ?, ?)", [
        id,
        `Assigned to ${user.name} for ${allowed.name}.`,
        now,
      ]);
      await logActivity(db, allowed.category, `${user.name} claimed ${allowed.lead_name}`, `${allowed.name}`);
      return id;
    });
    reply.status(201);
    return await claimDto(db, result);
  });

  app.post('/api/sales/claims/bulk', async (request) => {
    const user = salesUser(request);
    // Taking several leads at once is offered to Reach salespeople only for now.
    if (user.category !== 'reach') throw new HttpError(403, 'forbidden', 'Taking several leads at once is not available for your team yet.');
    const body = bulkClaimBody.parse(request.body);
    const member = await one<{ workspace_id: string }>(db, 'SELECT workspace_id FROM workspace_members WHERE workspace_id = ? AND user_id = ?', [body.workspaceId, user.id]);
    if (!member) throw new HttpError(404, 'not_found', 'You do not work in that service.');
    const { claimed } = await bulkAssign(db, user.name, {
      workspaceId: body.workspaceId,
      ownerId: user.id,
      move: false,
      dryRun: false,
      selection: { kind: 'ids', leadIds: body.leadIds },
      describe: (total) => `${user.name} claimed ${total} ${total === 1 ? 'lead' : 'leads'}`,
    });
    const dtos = await claimDtos(db, claimed.map((c) => c.id));
    const taken = new Set(claimed.map((c) => c.leadId));
    return {
      claims: claimed.map((c) => ({ leadId: c.leadId, claim: dtos.get(c.id) })),
      gone: [...new Set(body.leadIds)].filter((id) => !taken.has(id)),
    };
  });

  app.patch<{ Params: { id: string } }>('/api/sales/claims/:id', async (request) => {
    const user = salesUser(request);
    const body = patchBody.parse(request.body);
    const claim = await ownedClaim(db, request.params.id, user.id);
    if (body.next !== undefined && body.next !== null && !isDateKey(body.next)) {
      throw new HttpError(400, 'invalid_request', 'Pick a valid date.');
    }
    await tx(db, async (db) => {
      const now = Date.now();
      let next = body.next;
      if (body.status !== undefined && body.status !== claim.status) {
        await run(db, 'UPDATE claims SET status = ?, verified = 0, verified_at = NULL, verified_by = NULL, verification_note = NULL WHERE id = ?', [body.status, claim.id]);
        await run(db, 'INSERT INTO claim_events (claim_id, status, at) VALUES (?, ?, ?)', [claim.id, body.status, now]);
        await syncInvalidContacts(db, claim.lead_id, user.id, now);
        await run(db, "INSERT INTO notes (claim_id, author_id, system, stage, text, at) VALUES (?, NULL, 1, ?, ?, ?)", [
          claim.id,
          body.status,
          `Stage changed to ${body.status}.`,
          now,
        ]);
        /* A follow-up date belongs to the Follow Up stage only. */
        if (body.status !== 'Follow Up') next = null;
        if (body.status === 'Meeting' || body.status === 'Won') {
          const info = await one<{ category: Category; name: string; lead_name: string }>(
            db,
            `SELECT w.category, w.name, l.name AS lead_name FROM claims c
               JOIN workspaces w ON w.id = c.workspace_id JOIN leads l ON l.id = c.lead_id WHERE c.id = ?`,
            [claim.id],
          );
          if (info) await logActivity(db, info.category, `${user.name} moved ${info.lead_name} to ${body.status}`, info.name);
        }
      }
      if (next !== undefined) await run(db, 'UPDATE claims SET next_follow_up = ? WHERE id = ?', [next, claim.id]);
      await run(db, 'UPDATE claims SET last_activity_at = ? WHERE id = ?', [now, claim.id]);
    });
    return await claimDto(db, claim.id);
  });

  /** The salesperson tapped Call on one of their leads. A second tap straight after is the same call. */
  app.post<{ Params: { id: string } }>('/api/sales/claims/:id/calls', async (request) => {
    const user = salesUser(request);
    const claim = await ownedClaim(db, request.params.id, user.id);
    await tx(db, async (db) => {
      const now = Date.now();
      // Holding the claim makes a second tap arriving at the same moment wait and then see the first.
      await run(db, 'SELECT id FROM claims WHERE id = ? FOR UPDATE', [claim.id]);
      const repeat = await one(db, 'SELECT 1 AS x FROM call_taps WHERE claim_id = ? AND user_id = ? AND at > ? LIMIT 1', [claim.id, user.id, now - REPEAT_CALL_MS]);
      if (!repeat) await run(db, 'INSERT INTO call_taps (claim_id, user_id, at) VALUES (?, ?, ?)', [claim.id, user.id, now]);
    });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/sales/claims/:id/notes', async (request, reply) => {
    const user = salesUser(request);
    const body = noteBody.parse(request.body);
    const claim = await ownedClaim(db, request.params.id, user.id);
    const added = await tx(db, async (db) => {
      const now = Date.now();
      // Copies of one note can arrive together; holding the claim makes the second wait and then see the first.
      await run(db, 'SELECT id FROM claims WHERE id = ? FOR UPDATE', [claim.id]);
      const repeat = await one(db, 'SELECT 1 AS x FROM notes WHERE claim_id = ? AND author_id = ? AND system = 0 AND stage = ? AND text = ? AND at > ? LIMIT 1', [
        claim.id,
        user.id,
        body.stage,
        body.text,
        now - REPEAT_NOTE_MS,
      ]);
      if (repeat) return false;
      await run(db, 'INSERT INTO notes (claim_id, author_id, system, stage, text, at) VALUES (?, ?, 0, ?, ?, ?)', [claim.id, user.id, body.stage, body.text, now]);
      await run(db, 'UPDATE claims SET last_activity_at = ? WHERE id = ?', [now, claim.id]);
      return true;
    });
    reply.status(added ? 201 : 200);
    return await claimDto(db, claim.id);
  });

  /** A salesperson can reword their own notes. System lines and other people's notes are off limits. */
  app.patch<{ Params: { id: string } }>('/api/sales/notes/:id', async (request) => {
    const user = salesUser(request);
    const body = editNoteBody.parse(request.body);
    const id = Number(request.params.id);
    const note = Number.isInteger(id)
      ? await one<{ claim_id: string; author_id: string | null; system: number }>(
          db,
          'SELECT n.claim_id, n.author_id, n.system FROM notes n JOIN claims c ON c.id = n.claim_id WHERE n.id = ? AND c.owner_id = ?',
          [id, user.id],
        )
      : undefined;
    if (!note || note.system === 1 || note.author_id !== user.id) throw new HttpError(404, 'not_found', 'That note is not yours to edit.');
    await run(db, 'UPDATE notes SET text = ?, edited_at = ? WHERE id = ?', [body.text, Date.now(), id]);
    return await claimDto(db, note.claim_id);
  });

  /** A salesperson can delete their own notes. System lines and other people's notes are off limits. */
  app.delete<{ Params: { id: string } }>('/api/sales/notes/:id', async (request) => {
    const user = salesUser(request);
    const id = Number(request.params.id);
    const note = Number.isInteger(id)
      ? await one<{ claim_id: string; author_id: string | null; system: number }>(
          db,
          'SELECT n.claim_id, n.author_id, n.system FROM notes n JOIN claims c ON c.id = n.claim_id WHERE n.id = ? AND c.owner_id = ?',
          [id, user.id],
        )
      : undefined;
    if (!note || note.system === 1 || note.author_id !== user.id) throw new HttpError(404, 'not_found', 'That note is not yours to delete.');
    await run(db, 'DELETE FROM notes WHERE id = ?', [id]);
    await run(db, 'UPDATE claims SET last_activity_at = ? WHERE id = ?', [Date.now(), note.claim_id]);
    return await claimDto(db, note.claim_id);
  });

  app.post('/api/sales/notifications/read', async (request) => {
    const user = salesUser(request);
    const body = readBody.parse(request.body);
    await tx(db, async (db) => {
      for (const key of body.keys) {
        await run(db, 'INSERT INTO notification_reads (user_id, key) VALUES (?, ?) ON CONFLICT DO NOTHING', [user.id, key]);
      }
    });
    return { ok: true };
  });
}
