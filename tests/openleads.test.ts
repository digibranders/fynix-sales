import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { all, fillStateNames, insertMany, one, openDb, run } from '../src/db.js';
import { LEAD_COLUMNS, leadValues } from '../src/domain.js';
import type { ParsedLead } from '../src/importer.js';
import { seedDatabase } from '../src/seed.js';
import { stateOf } from '../src/states.js';

const PASSWORD = 'test-password-123';
const SERVICE = 'reach-website';
let app: FastifyInstance;
let db: Db;
let aisha = '';
let aishaId = '';
let listId = '';

interface Lead {
  id: string;
  name: string;
  st: string;
  open: string[];
  work: Record<string, unknown>;
}
interface Page {
  open: number;
  total: number;
  page: number;
  leads: Lead[];
}
interface Facets {
  open: number;
  has: { phone: number; web: number; email: number };
  states: Record<string, number>;
  groups: Record<string, number>;
}

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie);
  return `ld_session=${cookie.value}`;
}

async function get<T>(url: string, cookie = aisha): Promise<{ status: number; body: T }> {
  const res = await app.inject({ method: 'GET', url, headers: { cookie } });
  return { status: res.statusCode, body: JSON.parse(res.body) as T };
}

/** Every lead that matches, gathered page by page. */
async function matching(params: string): Promise<{ ids: string[]; total: number }> {
  const ids: string[] = [];
  for (let page = 0; ; page += 1) {
    const { body } = await get<Page>(`/api/sales/leads?service=${SERVICE}&page=${page}${params}`);
    const { total } = body;
    ids.push(...body.leads.map((l) => l.id));
    assert.ok(body.leads.length <= 20);
    if (ids.length >= total || body.leads.length === 0) return { ids, total };
  }
}

/* The rules the phone used to apply to the whole list, kept here to prove the server answers the same. */
interface Row {
  id: string;
  name: string;
  company: string;
  job_title: string;
  keywords: string;
  area: string;
  city: string;
  address: string;
  google_category: string;
  emails: string;
  phone: string;
  personal_number: string;
  website: string;
  state: string;
}
const GBC = JSON.parse(readFileSync(new URL('../web/assets/gbc.json', import.meta.url), 'utf8')) as { cats: [string, number, number][] };
const GROUP_OF = new Map(GBC.cats.map((c) => [c[0].toLowerCase(), c[1]]));
const hasField = (r: Row, k: string): boolean => (k === 'web' ? /^https?:\/\//i.test(r.website) : k === 'phone' ? !!(r.personal_number || r.phone) : (JSON.parse(r.emails || '[]') as string[]).length > 0);
const matchQ = (r: Row, q: string): boolean => (r.name + ' ' + r.company + ' ' + r.job_title + ' ' + r.keywords + ' ' + r.area + ' ' + r.google_category + ' ' + (JSON.parse(r.emails || '[]') as string[]).join(' ')).toLowerCase().includes(q.trim().toLowerCase());

async function openRows(): Promise<Row[]> {
  return all<Row>(
    db,
    `SELECT l.* FROM leads l JOIN workspace_lists wl ON wl.list_id = l.list_id AND wl.workspace_id = ? JOIN lists s ON s.id = l.list_id
      WHERE s.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.lead_id = l.id AND c.workspace_id = wl.workspace_id)
      ORDER BY lower(l.name), l.id`,
    [SERVICE],
  );
}

function lead(over: Partial<ParsedLead> & { name: string; externalId: string }): ParsedLead {
  return {
    googleCategory: '', area: '', city: '', address: '', phone: '', website: '', emails: [], whatsapp: '', hours: [], company: '', jobTitle: '',
    personalNumber: '', keywords: '', linkedinUrl: '', country: '', state: '', socialLinks: [], mainCategory: '', ...over,
  };
}

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD);
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
  aisha = await login('aisha@fynix.test');
  aishaId = (await one<{ id: string }>(db, "SELECT id FROM users WHERE email = 'aisha@fynix.test'"))?.id ?? '';
  listId = (await one<{ list_id: string }>(db, 'SELECT list_id FROM workspace_lists WHERE workspace_id = ? LIMIT 1', [SERVICE]))?.list_id ?? '';
  assert.ok(aishaId && listId);
  const cats = [GBC.cats[0]?.[0] ?? '', GBC.cats[50]?.[0] ?? '', 'Diamond merchant', 'Not a Google category'];
  const extra: ParsedLead[] = Array.from({ length: 60 }, (_, i) =>
    lead({
      name: `Parity ${String(i).padStart(2, '0')}`,
      externalId: `parity-${i}`,
      googleCategory: cats[i % cats.length] ?? '',
      area: i % 5 === 0 ? 'Kothrud' : '',
      address: i % 3 === 0 ? 'MG Road, Pune, Maharashtra 411001, India' : '',
      city: i % 4 === 0 ? 'Bengaluru' : '',
      state: i % 7 === 0 ? 'gujarat' : '',
      phone: i % 2 === 0 ? '+91 98000 00000' : '',
      personalNumber: i % 9 === 0 ? '+91 97000 00000' : '',
      website: i % 3 === 1 ? 'https://example.com' : i % 3 === 2 ? 'example.org' : '',
      emails: i % 6 === 0 ? [`owner${i}@shop.in`] : [],
      company: i % 8 === 0 ? '100% Gold_Works' : '',
    }),
  );
  await insertMany(db, 'leads', LEAD_COLUMNS, extra.map((l, i) => leadValues(`parity-lead-${i}`, listId, l)));
});

after(async () => {
  await app.close();
  await db.close();
});

describe('what the sales screen is sent when it opens', () => {
  it('is only the leads this person is working on, plus how many are open per service', async () => {
    await run(db, 'DELETE FROM claims');
    const one_ = (await openRows())[0];
    assert.ok(one_);
    await run(db, 'INSERT INTO claims (id, lead_id, workspace_id, owner_id, status, last_activity_at, created_at) VALUES (?, ?, ?, ?, ?, 0, 0)', ['boot-claim', one_.id, SERVICE, aishaId, 'New']);
    const { body } = await get<{ leads: Lead[]; openCounts: Record<string, number> }>('/api/sales/bootstrap');
    assert.deepEqual(body.leads.map((l) => l.id), [one_.id]);
    assert.equal(body.openCounts[SERVICE], (await openRows()).length);
    await run(db, 'DELETE FROM claims');
  });
});

describe('one page of open leads', () => {
  it('matches what filtering the whole list on the phone gave, for every filter and mix', async () => {
    const rows = await openRows();
    const cases: { params: string; keep: (r: Row) => boolean }[] = [
      { params: '', keep: () => true },
      ...['phone', 'web', 'email'].flatMap((k) => [
        { params: `&need=${k}`, keep: (r: Row) => hasField(r, k) },
        { params: `&without=${k}`, keep: (r: Row) => !hasField(r, k) },
      ]),
      { params: '&need=phone&without=web', keep: (r) => hasField(r, 'phone') && !hasField(r, 'web') },
      ...['Maharashtra', 'Karnataka', 'Gujarat', 'Kerala'].map((s) => ({ params: `&state=${s}`, keep: (r: Row) => stateOf(r.state, r.address, r.city) === s })),
      ...[GROUP_OF.get((GBC.cats[0]?.[0] ?? '').toLowerCase()), GROUP_OF.get((GBC.cats[50]?.[0] ?? '').toLowerCase()), GROUP_OF.get('diamond dealer')].map((g) => ({
        params: `&group=${g}`,
        keep: (r: Row) => GROUP_OF.get(r.google_category.toLowerCase() === 'diamond merchant' ? 'diamond dealer' : r.google_category.toLowerCase()) === g,
      })),
      ...['parity 1', 'KOTHRUD', 'owner12@shop', '100%', 'gold_', 'diamond', 'zzz-nothing'].map((q) => ({ params: `&q=${encodeURIComponent(q)}`, keep: (r: Row) => matchQ(r, q) })),
      { params: '&q=parity&state=Maharashtra&need=phone', keep: (r) => matchQ(r, 'parity') && stateOf(r.state, r.address, r.city) === 'Maharashtra' && hasField(r, 'phone') },
    ];
    for (const { params, keep } of cases) {
      const expected = rows.filter(keep).map((r) => r.id);
      const got = await matching(params);
      assert.deepEqual(got.ids, expected, `leads for "${params}"`);
      assert.equal(got.total, expected.length, `total for "${params}"`);
    }
  });

  it('gives counts for the filter choices that agree with the list', async () => {
    const rows = await openRows();
    const { body } = await get<Facets>(`/api/sales/leads/facets?service=${SERVICE}`);
    assert.equal(body.open, rows.length);
    for (const k of ['phone', 'web', 'email'] as const) assert.equal(body.has[k], rows.filter((r) => hasField(r, k)).length, k);
    for (const [name, n] of Object.entries(body.states)) assert.equal(n, rows.filter((r) => stateOf(r.state, r.address, r.city) === name).length, name);
    for (const [group, n] of Object.entries(body.groups)) assert.equal((await matching(`&group=${group}`)).total, n, `group ${group}`);
  });

  it('leaves out claimed leads and deactivated lists, and keeps the page number in range', async () => {
    const [first] = await openRows();
    assert.ok(first);
    await run(db, "INSERT INTO claims (id, lead_id, workspace_id, owner_id, status, last_activity_at, created_at) VALUES ('page-claim', ?, ?, ?, 'New', 0, 0)", [first.id, SERVICE, aishaId]);
    assert.equal((await matching('')).ids.includes(first.id), false);
    const far = (await get<Page>(`/api/sales/leads?service=${SERVICE}&page=999`)).body;
    assert.equal(far.page, Math.ceil(far.total / 20) - 1);
    assert.ok(far.leads.length > 0);
    await run(db, 'UPDATE lists SET archived_at = 1 WHERE id = ?', [listId]);
    const rest = (await matching('')).ids;
    assert.equal(rest.some((id) => id.startsWith('parity-lead-')), false);
    await run(db, 'UPDATE lists SET archived_at = NULL WHERE id = ?', [listId]);
    await run(db, "DELETE FROM claims WHERE id = 'page-claim'");
  });

  it('is only for a salesperson, in a service they work in', async () => {
    assert.equal((await get('/api/sales/leads?service=scale-website')).status, 404);
    assert.equal((await get('/api/sales/leads/facets?service=scale-website')).status, 404);
    assert.equal((await get(`/api/sales/leads?service=${SERVICE}`, await login('aarav@fynix.test'))).status, 403);
    assert.equal((await get('/api/sales/leads')).status, 400);
  });
});

describe('leads imported before their state was stored', () => {
  it('get it worked out once', async () => {
    await run(db, "UPDATE leads SET state_name = NULL WHERE id IN ('parity-lead-0', 'parity-lead-3')");
    assert.equal(await fillStateNames(db), 2);
    assert.equal(await fillStateNames(db), 0);
    assert.equal((await one<{ state_name: string }>(db, "SELECT state_name FROM leads WHERE id = 'parity-lead-3'"))?.state_name, 'Maharashtra');
  });
});
