import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import type { SessionUser } from '../auth.js';
import { CATEGORIES, all, inClause, one, run, tx } from '../db.js';
import type { Category, Params } from '../db.js';
import { CATEGORY_INFO, HttpError, STAGES, initials, logActivity, monthStartMs } from '../domain.js';
import { leadsQuery, loadLeads, loadPeople } from './admin.js';

interface WorkspaceRow {
  id: string;
  category: Category;
  key: string;
  name: string;
  icon: string;
  color: string;
}

interface VerificationRow {
  id: string;
  lead_id: string;
  workspace_id: string;
  owner_id: string;
  status: string;
  verified: number;
  verified_at: number | null;
  verified_by: string | null;
  verification_note: string | null;
  lead_name: string;
  lead_area: string;
  lead_city: string;
  lead_company: string;
  lead_job_title: string;
  lead_phone: string;
  workspace_name: string;
  workspace_category: Category;
  owner_name: string;
  closed_at: number;
  latest_note: string | null;
}

const periodQuery = z.object({
  period: z.enum(['today', 'week', 'month', 'date']).default('month'),
  /** The day to look at when the period is "date", or a day inside an earlier week or month, as YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** The page opens on today's numbers, so that is what its first data covers. */
const openingQuery = periodQuery.extend({ period: periodQuery.shape.period.unwrap().default('today') });

/** The window a period covers: today, this week or month so far, an earlier whole week or month, or one chosen day. */
function periodRange(period: 'today' | 'week' | 'month' | 'date', date: string | undefined, now = new Date()): { since: number; until: number } {
  /** The chosen day as a local date; a week or month with no day means the current one, which runs up to now. */
  const chosen = (): Date | null => {
    if (date === undefined) return null;
    const [y, m, d] = date.split('-').map(Number);
    const day = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
    if (Number.isNaN(day.getTime())) throw new HttpError(400, 'invalid_request', 'Pick a valid date.');
    return day;
  };
  if (period === 'date') {
    const day = chosen();
    if (!day) throw new HttpError(400, 'invalid_request', 'Pick a valid date.');
    return { since: day.getTime(), until: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() };
  }
  if (period === 'month') {
    const day = chosen();
    if (!day) return { since: monthStartMs(now), until: 8.64e15 };
    return { since: new Date(day.getFullYear(), day.getMonth(), 1).getTime(), until: new Date(day.getFullYear(), day.getMonth() + 1, 1).getTime() };
  }
  if (period === 'week') {
    const day = chosen();
    if (day) {
      const monday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7));
      return { since: monday.getTime(), until: new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7).getTime() };
    }
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    today.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    return { since: today.getTime(), until: 8.64e15 };
  }
  return { since: new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), until: 8.64e15 };
}

const verifyBody = z.object({
  verified: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  note: z.string().max(500).optional(),
  status: z.enum(STAGES).optional(),
});

/** The signed-in manager and the categories they may look at: one, or both when none was chosen. */
function manager(request: FastifyRequest): { user: SessionUser; scope: Category[] } {
  const user = request.user;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Please sign in.');
  if (user.role !== 'manager') throw new HttpError(403, 'forbidden', 'This area is for managers.');
  if (user.mustChangePassword) throw new HttpError(403, 'password_change_required', 'Change your password first.');
  return { user, scope: user.category ? [user.category] : [...CATEGORIES] };
}

/** Views and verification tools for managers: team stats, closed deal verification, and lead views. */
export function registerManagerRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/manager/bootstrap', async (request) => {
    const { user, scope } = manager(request);
    const { period, date } = openingQuery.parse(request.query);
    const range = periodRange(period, date);
    const workspaces = (await all<WorkspaceRow>(db, 'SELECT id, category, key, name, icon, color FROM workspaces ORDER BY category, position, name')).filter((w) =>
      scope.includes(w.category),
    );
    const people = await loadPeople(db, scope, range.since, range.until, true);
    return {
      period,
      date,
      me: { id: user.id, name: user.name, ini: initials(user.name), email: user.email },
      categories: Object.fromEntries(scope.map((c) => [c, CATEGORY_INFO[c]])),
      workspaces,
      people: people.map(({ email: _email, ...rest }) => rest),
    };
  });

  app.get('/api/manager/leads', async (request) => {
    const { scope } = manager(request);
    return loadLeads(db, leadsQuery.parse(request.query), scope, 25);
  });

  /** Every lead one salesperson owns, with where it stands, how it got there, and the notes they wrote. */
  app.get<{ Params: { id: string } }>('/api/manager/people/:id/leads', async (request) => {
    const { scope } = manager(request);
    const { period, date, older } = periodQuery.extend({ older: z.enum(['1']).optional() }).parse(request.query);
    const range = periodRange(period, date);
    const person = await one<{ id: string; name: string }>(db, `SELECT id, name FROM users WHERE id = ? AND role = 'sales' AND category IN (${inClause(scope)})`, [request.params.id, ...scope]);
    if (!person) throw new HttpError(404, 'not_found', 'Salesperson not found.');
    const claims = await all<{
      id: string;
      status: string;
      next_follow_up: string | null;
      last_activity_at: number;
      lead_name: string;
      lead_company: string;
      lead_job_title: string;
      lead_area: string;
      lead_phone: string;
      workspace_name: string;
      workspace_category: Category;
    }>(
      db,
      `SELECT c.id, c.status, c.next_follow_up, c.last_activity_at,
              l.name AS lead_name, l.company AS lead_company, l.job_title AS lead_job_title, l.area AS lead_area, l.phone AS lead_phone,
              w.name AS workspace_name, w.category AS workspace_category
         FROM claims c JOIN leads l ON l.id = c.lead_id JOIN workspaces w ON w.id = c.workspace_id
        WHERE c.owner_id = ? AND ${older ? 'c.created_at < ?' : 'c.created_at >= ? AND c.created_at < ?'}
          AND c.id IN (SELECT e.claim_id FROM claim_events e WHERE e.status <> 'New' GROUP BY e.claim_id HAVING MIN(e.at) >= ? AND MIN(e.at) < ?)
        ORDER BY c.last_activity_at DESC, c.id`,
      older ? [person.id, range.since, range.since, range.until] : [person.id, range.since, range.until, range.since, range.until],
    );
    const ids = claims.map((c) => c.id);
    const noteRows = ids.length
      ? await all<{ id: number; claim_id: string; stage: string; text: string; at: number }>(
          db,
          `SELECT id, claim_id, stage, text, at FROM notes WHERE system = 0 AND claim_id IN (${inClause(ids)}) ORDER BY at DESC, id DESC`,
          ids,
        )
      : [];
    const eventRows = ids.length
      ? await all<{ claim_id: string; status: string; at: number }>(db, `SELECT claim_id, status, at FROM claim_events WHERE claim_id IN (${inClause(ids)}) ORDER BY at, id`, ids)
      : [];
    return {
      person: { id: person.id, name: person.name },
      leads: claims.map((c) => ({
        id: c.id,
        leadName: c.lead_name,
        company: c.lead_company,
        jobTitle: c.lead_job_title,
        area: c.lead_area,
        phone: c.lead_phone,
        workspaceName: c.workspace_name,
        category: c.workspace_category,
        status: c.status,
        nextFollowUp: c.status === 'Follow Up' ? c.next_follow_up : null,
        lastActivityAt: c.last_activity_at,
        history: eventRows.filter((e) => e.claim_id === c.id).map((e) => ({ status: e.status, at: e.at })),
        notes: noteRows.filter((n) => n.claim_id === c.id).map((n) => ({ id: n.id, stage: n.stage, text: n.text, at: n.at })),
      })),
    };
  });

  app.get<{ Querystring: { userId?: string; category?: Category; period?: string; date?: string } }>('/api/manager/verifications', async (request) => {
    const { scope } = manager(request);
    const qCat = request.query.category;
    const qUser = request.query.userId;
    const cats = qCat && scope.includes(qCat) ? [qCat] : scope;
    if (cats.length === 0) return [];
    const marks = inClause(cats);
    const params: Params = [...cats];
    let extra = '';
    if (qUser) {
      extra += ' AND c.owner_id = ?';
      params.push(qUser);
    }
    // With a period, list exactly the claims the Paid count covers: those that reached Paid in that window.
    let wonFilter = "(c.status = 'Won' OR c.verified IN (1, 2))";
    if (request.query.period !== undefined) {
      const { period, date } = periodQuery.parse({ period: request.query.period, date: request.query.date });
      const range = periodRange(period, date);
      wonFilter = "c.id IN (SELECT e.claim_id FROM claim_events e WHERE e.status = 'Won' AND e.at >= ? AND e.at < ?)";
      params.unshift(range.since, range.until);
    }
    const rows = await all<VerificationRow>(
      db,
      `SELECT c.id, c.lead_id, c.workspace_id, c.owner_id, c.status, c.verified, c.verified_at, c.verified_by, c.verification_note,
              l.name AS lead_name, l.area AS lead_area, l.city AS lead_city, l.company AS lead_company, l.job_title AS lead_job_title, l.phone AS lead_phone,
              w.name AS workspace_name, w.category AS workspace_category,
              u.name AS owner_name,
              COALESCE((SELECT MAX(e.at) FROM claim_events e WHERE e.claim_id = c.id AND e.status = 'Won'), c.last_activity_at) AS closed_at,
              (SELECT n.text FROM notes n WHERE n.claim_id = c.id AND n.system = 0 ORDER BY n.at DESC, n.id DESC LIMIT 1) AS latest_note
         FROM claims c
         JOIN leads l ON l.id = c.lead_id
         JOIN workspaces w ON w.id = c.workspace_id
         JOIN users u ON u.id = c.owner_id
        WHERE ${wonFilter} AND w.category IN (${marks})${extra}
        ORDER BY c.verified ASC, closed_at DESC`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      leadId: r.lead_id,
      workspaceId: r.workspace_id,
      ownerId: r.owner_id,
      status: r.status,
      verified: r.verified ?? 0,
      verifiedAt: r.verified_at,
      verifiedBy: r.verified_by,
      verificationNote: r.verification_note,
      leadName: r.lead_name,
      leadArea: r.lead_area,
      leadCity: r.lead_city,
      leadCompany: r.lead_company,
      leadJobTitle: r.lead_job_title,
      leadPhone: r.lead_phone,
      workspaceName: r.workspace_name,
      workspaceCategory: r.workspace_category,
      ownerName: r.owner_name,
      closedAt: r.closed_at,
      latestNote: r.latest_note,
    }));
  });

  app.patch<{ Params: { id: string } }>('/api/manager/claims/:id/verify', async (request) => {
    const { user, scope } = manager(request);
    const claimId = request.params.id;
    const body = verifyBody.parse(request.body);

    const claim = await one<{
      id: string;
      lead_id: string;
      workspace_id: string;
      owner_id: string;
      status: string;
      verified: number;
      category: Category;
      lead_name: string;
      workspace_name: string;
    }>(
      db,
      `SELECT c.id, c.lead_id, c.workspace_id, c.owner_id, c.status, c.verified, w.category, w.name AS workspace_name, l.name AS lead_name
         FROM claims c
         JOIN workspaces w ON w.id = c.workspace_id
         JOIN leads l ON l.id = c.lead_id
        WHERE c.id = ?`,
      [claimId],
    );
    if (!claim) throw new HttpError(404, 'not_found', 'Claim not found.');
    if (!scope.includes(claim.category)) throw new HttpError(403, 'forbidden', 'You cannot manage this category.');

    const now = Date.now();
    const nextStatus = body.status ?? claim.status;
    const statusChanged = nextStatus !== claim.status;

    await tx(db, async (txDb) => {
      await run(
        txDb,
        'UPDATE claims SET status = ?, verified = ?, verified_at = ?, verified_by = ?, verification_note = ?, last_activity_at = ? WHERE id = ?',
        [nextStatus, body.verified, now, user.id, body.note ?? null, now, claimId],
      );

      if (statusChanged) {
        await run(txDb, 'INSERT INTO claim_events (claim_id, status, at) VALUES (?, ?, ?)', [claimId, nextStatus, now]);
        await run(txDb, 'INSERT INTO notes (claim_id, author_id, system, stage, text, at) VALUES (?, NULL, 1, ?, ?, ?)', [
          claimId,
          nextStatus,
          `Manager ${user.name} changed stage to ${nextStatus}.`,
          now,
        ]);
      }

      const stateDesc = body.verified === 1 ? 'Verified (True)' : body.verified === 2 ? 'Rejected (False)' : 'Pending verification';
      const noteText = `Manager ${user.name} marked won claim as ${stateDesc}${body.note ? ': ' + body.note : '.'}`;
      await run(txDb, 'INSERT INTO notes (claim_id, author_id, system, stage, text, at) VALUES (?, NULL, 1, ?, ?, ?)', [
        claimId,
        nextStatus,
        noteText,
        now,
      ]);

      await logActivity(
        txDb,
        claim.category,
        `Manager ${user.name} verified ${claim.lead_name}: ${body.verified === 1 ? 'True' : 'False'}`,
        claim.workspace_name,
      );
    });

    return { ok: true, verified: body.verified, status: nextStatus };
  });
}
