import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { all, one, openDb, run } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';

const PASSWORD = 'test-password-123';
let app: FastifyInstance;
let db: Db;

interface LeadsBody {
  total: number;
  leads: { id: string; owners: Record<string, { id: string; name: string }> }[];
}
interface OwnersBody {
  people: { id: string; name: string; count: number }[];
  assigned: number;
  unassigned: number;
}

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie);
  return `ld_session=${cookie.value}`;
}

async function get<T>(cookie: string, url: string): Promise<{ status: number; body: T }> {
  const res = await app.inject({ method: 'GET', url, headers: { cookie } });
  return { status: res.statusCode, body: JSON.parse(res.body) as T };
}

async function expectedLeads(sql: string, params: string[] = []): Promise<string[]> {
  return (await all<{ id: string }>(db, sql, params)).map((r) => r.id).sort();
}

let priyaId = '';

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD);
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
  const priya = await one<{ id: string }>(db, "SELECT id FROM users WHERE email = 'priya@fynix.test'");
  assert.ok(priya);
  priyaId = priya.id;
  // Priya holds three Scale leads, one of them in two services.
  const services = await all<{ id: string }>(db, "SELECT w.id FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id WHERE m.user_id = ? ORDER BY w.id", [priyaId]);
  const leads = await all<{ id: string }>(db, "SELECT l.id FROM leads l JOIN lists s ON s.id = l.list_id WHERE s.category = 'scale' AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.lead_id = l.id) ORDER BY l.id LIMIT 3");
  const [first, second] = services;
  assert.ok(first && second && leads.length === 3);
  const pairs = [...leads.map((l) => [l.id, first.id] as const), [leads[0]?.id ?? '', second.id] as const];
  for (const [i, [leadId, workspaceId]] of pairs.entries()) {
    await run(db, 'INSERT INTO claims (id, lead_id, workspace_id, owner_id, status, last_activity_at, created_at) VALUES (?, ?, ?, ?, ?, 0, 0)', [`owner-filter-${i}`, leadId, workspaceId, priyaId, 'New']);
  }
});

after(async () => {
  await app.close();
  await db.close();
});

describe('the admin assigned-to filter', () => {
  it('shows only the leads one person owns, counted once even with several services', async () => {
    const aarav = await login('aarav@fynix.test');
    const mine = await expectedLeads('SELECT DISTINCT lead_id AS id FROM claims WHERE owner_id = ?', [priyaId]);
    assert.ok(mine.length >= 3);
    const res = (await get<LeadsBody>(aarav, `/api/admin/leads?owner=${priyaId}`)).body;
    assert.equal(res.total, mine.length);
    for (const lead of res.leads) assert.ok(Object.values(lead.owners).some((o) => o.id === priyaId));
  });

  it('splits the leads into assigned and not assigned', async () => {
    const aarav = await login('aarav@fynix.test');
    const everything = (await get<LeadsBody>(aarav, '/api/admin/leads')).body.total;
    const assigned = (await get<LeadsBody>(aarav, '/api/admin/leads?owner=__any')).body;
    const free = (await get<LeadsBody>(aarav, '/api/admin/leads?owner=__none')).body;
    assert.equal(assigned.total, (await expectedLeads('SELECT DISTINCT lead_id AS id FROM claims')).length);
    assert.equal(assigned.total + free.total, everything);
    for (const lead of assigned.leads) assert.ok(Object.keys(lead.owners).length > 0);
    for (const lead of free.leads) assert.deepEqual(lead.owners, {});
  });

  it('works together with the category and search filters', async () => {
    const aarav = await login('aarav@fynix.test');
    const res = (await get<LeadsBody>(aarav, `/api/admin/leads?category=reach&owner=${priyaId}`)).body;
    assert.equal(res.total, 0, 'Priya is a Scale person');
    const none = (await get<LeadsBody>(aarav, `/api/admin/leads?owner=${priyaId}&q=zzzznotalead`)).body;
    assert.equal(none.total, 0);
    assert.equal((await get<LeadsBody>(aarav, '/api/admin/leads?owner=nobody')).body.total, 0);
  });

  it('lists the salespeople with how many leads each holds', async () => {
    const aarav = await login('aarav@fynix.test');
    const body = (await get<OwnersBody>(aarav, '/api/admin/leads/owners')).body;
    const priya = body.people.find((p) => p.id === priyaId);
    assert.equal(priya?.count, (await get<LeadsBody>(aarav, `/api/admin/leads?owner=${priyaId}`)).body.total);
    assert.equal(body.assigned, (await get<LeadsBody>(aarav, '/api/admin/leads?owner=__any')).body.total);
    assert.equal(body.unassigned, (await get<LeadsBody>(aarav, '/api/admin/leads?owner=__none')).body.total);
    const salespeople = await expectedLeads("SELECT id FROM users WHERE role = 'sales' AND active = 1");
    assert.deepEqual(body.people.map((p) => p.id).sort(), salespeople);
    assert.deepEqual(body.people.map((p) => p.name), [...body.people.map((p) => p.name)].sort((a, b) => a.localeCompare(b)));
  });

  it('keeps to the chosen category, and hides a deactivated person who holds nothing', async () => {
    const aarav = await login('aarav@fynix.test');
    const reach = (await get<OwnersBody>(aarav, '/api/admin/leads/owners?category=reach')).body;
    assert.ok(!reach.people.some((p) => p.id === priyaId));
    assert.equal(reach.assigned + reach.unassigned, (await get<LeadsBody>(aarav, '/api/admin/leads?category=reach')).body.total);
    await run(
      db,
      "INSERT INTO users (id, name, email, password_hash, role, category, active, created_at) VALUES ('gone-1', 'Gone Person', 'gone@fynix.test', 'x', 'sales', 'scale', 0, 0)",
    );
    const body = (await get<OwnersBody>(aarav, '/api/admin/leads/owners?category=scale')).body;
    assert.ok(!body.people.some((p) => p.id === 'gone-1'));
    assert.ok(body.people.some((p) => p.id === priyaId));
  });

  it('is for the superadmin only', async () => {
    const priya = await login('priya@fynix.test');
    assert.equal((await get<unknown>(priya, '/api/admin/leads/owners')).status, 403);
  });
});
