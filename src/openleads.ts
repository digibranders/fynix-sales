import { readFileSync } from 'node:fs';
import type { Db, Params } from './db.js';
import { all, inClause, one } from './db.js';
import { claimDtos } from './domain.js';
import type { ClaimDto } from './domain.js';

/** Open leads per page on the salesperson's Leads tab. */
export const OPEN_PAGE = 20;
/** How many lead ids go into one query, well under Postgres's 65,535-parameter limit. */
const CHUNK = 5_000;

interface LeadRow {
  id: string;
  external_id: string;
  name: string;
  google_category: string;
  area: string;
  city: string;
  address: string;
  phone: string;
  website: string;
  emails: string;
  whatsapp: string;
  hours: string;
  company: string;
  job_title: string;
  personal_number: string;
  keywords: string;
  linkedin_url: string;
  country: string;
  state: string;
  state_name: string | null;
  social_links: string;
  workspace_id: string;
  archived: boolean;
}

interface ClaimLite {
  id: string;
  lead_id: string;
  workspace_id: string;
  owner_id: string;
}

/** A lead as one salesperson sees it: where it is still open, and their own work on it. */
export type SalesLead = Record<string, unknown> & { id: string; open: string[]; work: Record<string, ClaimDto> };

function parseJsonArray(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** The given leads as this salesperson sees them across their services, sorted by name. */
export async function loadSalesLeads(db: Db, userId: string, workspaceIds: string[], leadIds: string[]): Promise<SalesLead[]> {
  if (workspaceIds.length === 0 || leadIds.length === 0) return [];
  const marks = inClause(workspaceIds);
  const rows: LeadRow[] = [];
  const claims: ClaimLite[] = [];
  for (let start = 0; start < leadIds.length; start += CHUNK) {
    const ids = leadIds.slice(start, start + CHUNK);
    rows.push(
      ...(await all<LeadRow>(
        db,
        `SELECT l.id, l.external_id, l.name, l.google_category, l.area, l.city, l.address, l.phone, l.website,
                l.emails, l.whatsapp, l.hours, l.company, l.job_title, l.personal_number, l.keywords,
                l.linkedin_url, l.country, l.state, l.state_name, l.social_links, wl.workspace_id, (s.archived_at IS NOT NULL) AS archived
           FROM leads l JOIN workspace_lists wl ON wl.list_id = l.list_id JOIN lists s ON s.id = l.list_id
          WHERE wl.workspace_id IN (${marks}) AND l.id IN (${inClause(ids)})
          ORDER BY lower(l.name), l.id`,
        [...workspaceIds, ...ids],
      )),
    );
    claims.push(
      ...(await all<ClaimLite>(db, `SELECT id, lead_id, workspace_id, owner_id FROM claims WHERE workspace_id IN (${marks}) AND lead_id IN (${inClause(ids)})`, [...workspaceIds, ...ids])),
    );
  }
  const claimByPair = new Map(claims.map((c) => [`${c.lead_id}|${c.workspace_id}`, c]));
  const mine = claims.filter((c) => c.owner_id === userId).map((c) => c.id);
  const dtos = new Map<string, ClaimDto>();
  for (let start = 0; start < mine.length; start += CHUNK) {
    for (const [id, dto] of await claimDtos(db, mine.slice(start, start + CHUNK))) dtos.set(id, dto);
  }

  const byLead = new Map<string, { row: LeadRow; open: string[]; work: Record<string, ClaimDto> }>();
  for (const row of rows) {
    const claim = claimByPair.get(`${row.id}|${row.workspace_id}`);
    if (claim && claim.owner_id !== userId) continue; // taken by someone else: no trace of it
    if (!claim && row.archived) continue; // deactivated list: nothing new to claim, work already claimed carries on
    let entry = byLead.get(row.id);
    if (!entry) {
      entry = { row, open: [], work: {} };
      byLead.set(row.id, entry);
    }
    if (!claim) entry.open.push(row.workspace_id);
    else {
      const dto = dtos.get(claim.id);
      if (dto) entry.work[row.workspace_id] = dto;
    }
  }
  return [...byLead.values()]
    .filter(({ open, work }) => open.length > 0 || Object.keys(work).length > 0)
    .map(({ row, open, work }) => ({
      id: row.id,
      pid: row.external_id,
      name: row.name,
      cat: row.google_category,
      area: row.area,
      city: row.city,
      addr: row.address,
      phone: row.phone,
      web: row.website,
      email: parseJsonArray(row.emails),
      wa: row.whatsapp,
      hrs: parseJsonArray(row.hours),
      company: row.company || '',
      title: row.job_title || '',
      personalNumber: row.personal_number || '',
      keywords: row.keywords || '',
      linkedin: row.linkedin_url || '',
      country: row.country || '',
      state: row.state || '',
      st: row.state_name ?? '',
      social: parseJsonArray(row.social_links),
      open,
      work,
    }));
}

/* ---------- the open pool of one service ---------- */

/** Leads of a service that nobody has claimed in it, from lists that are active. */
const OPEN_FROM = `FROM leads l
   JOIN workspace_lists wl ON wl.list_id = l.list_id AND wl.workspace_id = ?
   JOIN lists s ON s.id = l.list_id
  WHERE s.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.lead_id = l.id AND c.workspace_id = wl.workspace_id)`;

const HAS_DETAIL = {
  phone: "(l.phone <> '' OR l.personal_number <> '')",
  web: "l.website ~* '^http(s){0,1}://'",
  email: "l.emails NOT IN ('', '[]')",
} as const;
export type Detail = keyof typeof HAS_DETAIL;
export const DETAILS = Object.keys(HAS_DETAIL) as Detail[];

/** Spellings the lead files use for categories that Google names differently. */
const CATEGORY_ALIAS: Record<string, string> = { 'diamond merchant': 'diamond dealer', 'gemstone jeweler': 'gemstone dealer', 'designer clothing store': 'clothing store' };

let groupCache: Map<string, number> | null = null;
/** Lower-case Google category name to its industry group, from the same file the sales screen reads. */
function categoryGroups(): Map<string, number> {
  if (groupCache) return groupCache;
  const data = JSON.parse(readFileSync(new URL('../web/assets/gbc.json', import.meta.url), 'utf8')) as { cats: [string, number, number][] };
  const groups = new Map(data.cats.map(([name, group]) => [name.toLowerCase(), group]));
  for (const [alias, name] of Object.entries(CATEGORY_ALIAS)) {
    const group = groups.get(name);
    if (group !== undefined && !groups.has(alias)) groups.set(alias, group);
  }
  groupCache = groups;
  return groups;
}

export interface OpenQuery {
  q: string;
  state: string;
  /** A city inside that state, or '' for all. */
  city: string;
  /** Industry group, or null for all. */
  group: number | null;
  need: Detail[];
  without: Detail[];
  page: number;
}

function openFilters(query: OpenQuery): { sql: string; params: Params } {
  const parts: string[] = [];
  const params: Params = [];
  const q = query.q.trim().toLowerCase();
  if (q) {
    parts.push("lower(concat_ws(' ', l.name, l.company, l.job_title, l.keywords, l.area, l.google_category, l.emails)) LIKE ? ESCAPE '\\'");
    params.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  }
  if (query.state) {
    parts.push('l.state_name = ?');
    params.push(query.state);
  }
  if (query.city) {
    parts.push('trim(l.city) = ?');
    params.push(query.city);
  }
  if (query.group !== null) {
    const names = [...categoryGroups()].filter(([, group]) => group === query.group).map(([name]) => name);
    if (names.length === 0) parts.push('FALSE');
    else {
      parts.push(`lower(l.google_category) IN (${inClause(names)})`);
      params.push(...names);
    }
  }
  for (const detail of query.need) parts.push(HAS_DETAIL[detail]);
  for (const detail of query.without) parts.push(`NOT (${HAS_DETAIL[detail]})`);
  return { sql: parts.map((p) => ` AND ${p}`).join(''), params };
}

const countOf = async (db: Db, sql: string, params: Params): Promise<number> => Number((await one<{ n: number | string }>(db, sql, params))?.n ?? 0);

/** How many open leads each of these services has. */
export async function openCounts(db: Db, workspaceIds: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const id of workspaceIds) counts[id] = await countOf(db, `SELECT COUNT(*) AS n ${OPEN_FROM}`, [id]);
  return counts;
}

/** One page of a service's open leads that match the filters, with how many match and how many are open in all. */
export async function openPage(db: Db, userId: string, workspaceIds: string[], workspaceId: string, query: OpenQuery) {
  const { sql, params } = openFilters(query);
  const open = await countOf(db, `SELECT COUNT(*) AS n ${OPEN_FROM}`, [workspaceId]);
  const total = sql ? await countOf(db, `SELECT COUNT(*) AS n ${OPEN_FROM}${sql}`, [workspaceId, ...params]) : open;
  const page = Math.min(query.page, Math.max(0, Math.ceil(total / OPEN_PAGE) - 1));
  const ids = (await all<{ id: string }>(db, `SELECT l.id ${OPEN_FROM}${sql} ORDER BY lower(l.name), l.id LIMIT ? OFFSET ?`, [workspaceId, ...params, OPEN_PAGE, page * OPEN_PAGE])).map((r) => r.id);
  return { open, total, page, leads: await loadSalesLeads(db, userId, workspaceIds, ids) };
}

/** The counts shown next to each filter choice, over everything open in the service. */
export async function openFacets(db: Db, workspaceId: string) {
  const totals = await one<Record<'open' | Detail, number | string>>(
    db,
    `SELECT COUNT(*) AS open, ${DETAILS.map((d) => `COUNT(*) FILTER (WHERE ${HAS_DETAIL[d]}) AS ${d}`).join(', ')} ${OPEN_FROM}`,
    [workspaceId],
  );
  const states: Record<string, number> = {};
  for (const row of await all<{ name: string | null; n: number | string }>(db, `SELECT l.state_name AS name, COUNT(*) AS n ${OPEN_FROM} GROUP BY l.state_name`, [workspaceId])) {
    if (row.name) states[row.name] = Number(row.n);
  }
  /* cities are listed under their state, as two states can have a city of the same name */
  const cities: Record<string, Record<string, number>> = {};
  for (const row of await all<{ state: string; city: string; n: number | string }>(
    db,
    `SELECT l.state_name AS state, trim(l.city) AS city, COUNT(*) AS n ${OPEN_FROM} AND l.state_name <> '' AND trim(l.city) <> '' GROUP BY l.state_name, trim(l.city)`,
    [workspaceId],
  )) {
    (cities[row.state] ??= {})[row.city] = Number(row.n);
  }
  const groups: Record<string, number> = {};
  const byGroup = categoryGroups();
  for (const row of await all<{ name: string; n: number | string }>(db, `SELECT lower(l.google_category) AS name, COUNT(*) AS n ${OPEN_FROM} GROUP BY lower(l.google_category)`, [workspaceId])) {
    const group = byGroup.get(row.name);
    if (group !== undefined) groups[group] = (groups[group] ?? 0) + Number(row.n);
  }
  return {
    open: Number(totals?.open ?? 0),
    has: { phone: Number(totals?.phone ?? 0), web: Number(totals?.web ?? 0), email: Number(totals?.email ?? 0) },
    states,
    cities,
    groups,
  };
}
