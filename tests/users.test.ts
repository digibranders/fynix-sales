import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { openDb } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';
import { salesView } from './helpers/salesview.js';

const PASSWORD = 'test-password-123';
const CSV = ['title,category,address,phone,website,place_id', 'Alpha Jewellers,Jewelry store,"Khar West, Mumbai",9820011111,https://alpha.example,p1'].join('\n');

let app: FastifyInstance;
let db: Db;

async function login(email: string, password = PASSWORD): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie, 'session cookie should be set');
  return `ld_session=${cookie.value}`;
}

async function call(cookie: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) {
  const res = await app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
  return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as Record<string, unknown>) : {} };
}

interface Person {
  id: string;
  email: string;
}
async function people(cookie: string): Promise<Person[]> {
  return ((await call(cookie, 'GET', '/api/admin/bootstrap')).body as unknown as { people: Person[] }).people;
}

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD, { jewelleryCsv: CSV });
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
});

after(async () => {
  await app.close();
  await db.close();
});

describe('deleting people', () => {
  it('lets only a superadmin delete, and never yourself', async () => {
    const aarav = await login('aarav@fynix.test');
    const list = await people(aarav);
    const self = list.find((p) => p.email === 'aarav@fynix.test');
    const karan = list.find((p) => p.email === 'karan@fynix.test');
    assert.ok(self && karan);
    assert.equal((await call(await login('priya@fynix.test'), 'DELETE', `/api/admin/users/${karan.id}`)).status, 403);
    assert.equal((await call(await login('nisha@fynix.test'), 'DELETE', `/api/admin/users/${karan.id}`)).status, 403);
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${self.id}`)).status, 400);
    assert.equal((await call(aarav, 'DELETE', '/api/admin/users/nobody')).status, 404);
    assert.equal((await call('', 'DELETE', `/api/admin/users/${karan.id}`)).status, 401);
  });

  it('refuses while the person still owns leads, then deletes once they are released', async () => {
    const aarav = await login('aarav@fynix.test');
    const priya = await login('priya@fynix.test');
    const boot = (await salesView(app, priya)).body as unknown as { leads: { id: string; open: string[] }[]; workspaces: { id: string }[] };
    const lead = boot.leads[0];
    const workspaceId = boot.workspaces[0]?.id;
    assert.ok(lead && workspaceId);
    assert.equal((await call(priya, 'POST', '/api/sales/claims', { leadId: lead.id, workspaceId })).status, 201);

    const priyaId = (await people(aarav)).find((p) => p.email === 'priya@fynix.test')?.id ?? '';
    const blocked = await call(aarav, 'DELETE', `/api/admin/users/${priyaId}`);
    assert.equal(blocked.status, 409);
    assert.match(String(blocked.body['message']), /still owns 1 leads/);

    assert.equal((await call(aarav, 'PUT', `/api/admin/leads/${lead.id}/owners/${workspaceId}`, { ownerId: null })).status, 200);
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${priyaId}`)).status, 200);
    assert.ok(!(await people(aarav)).some((p) => p.email === 'priya@fynix.test'));
    // the old session and the account are gone
    assert.equal((await call(priya, 'GET', '/api/sales/bootstrap')).status, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'priya@fynix.test', password: PASSWORD } })).statusCode, 401);
  });

  it('deletes someone who was only invited, and their invite link stops working', async () => {
    const aarav = await login('aarav@fynix.test');
    const created = await call(aarav, 'POST', '/api/admin/users', { name: 'Temp Person', email: 'temp@fynix.test', role: 'manager' });
    assert.equal(created.status, 201);
    const token = String(created.body['inviteUrl']).split('/').pop() ?? '';
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${String(created.body['id'])}`)).status, 200);
    assert.equal((await app.inject({ method: 'GET', url: `/api/auth/invite/${token}` })).statusCode, 404);
    assert.equal((await call(aarav, 'POST', '/api/admin/users', { name: 'Temp Again', email: 'temp@fynix.test', role: 'manager' })).status, 201, 'the email can be used again');
  });
});

describe('editing names', () => {
  it('lets anyone change their own name, and rejects empty or oversized names', async () => {
    const priya = await login('rohan@fynix.test');
    const ok = await call(priya, 'PATCH', '/api/auth/me', { name: '  Rohan K. Mehta ' });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { name: 'Rohan K. Mehta', ini: 'RM' });
    assert.equal(((await call(priya, 'GET', '/api/auth/me')).body as { name: string }).name, 'Rohan K. Mehta');
    assert.equal((await call(priya, 'PATCH', '/api/auth/me', { name: ' ' })).status, 400);
    assert.equal((await call(priya, 'PATCH', '/api/auth/me', { name: 'x'.repeat(81) })).status, 400);
    assert.equal((await call('', 'PATCH', '/api/auth/me', { name: 'Nobody Here' })).status, 401);
    // managers and superadmins can do it too
    assert.equal((await call(await login('nisha@fynix.test'), 'PATCH', '/api/auth/me', { name: 'Nisha V' })).status, 200);
    assert.equal((await call(await login('aarav@fynix.test'), 'PATCH', '/api/auth/me', { name: 'Aarav K' })).status, 200);
  });

  it('lets a superadmin rename anyone, and nobody else', async () => {
    const aarav = await login('aarav@fynix.test');
    const karan = (await people(aarav)).find((p) => p.email === 'karan@fynix.test');
    assert.ok(karan);
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${karan.id}`, { name: 'Karan J. Joshi' })).status, 200);
    const boot = (await call(aarav, 'GET', '/api/admin/bootstrap')).body as unknown as { people: { id: string; name: string; ini: string }[] };
    const renamed = boot.people.find((p) => p.id === karan.id);
    assert.equal(renamed?.name, 'Karan J. Joshi');
    assert.equal(renamed?.ini, 'KJ');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${karan.id}`, { name: 'K' })).status, 400);
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${karan.id}`, {})).status, 400);
    assert.equal((await call(await login('aisha@fynix.test'), 'PATCH', `/api/admin/users/${karan.id}`, { name: 'Hacked Name' })).status, 403);
    assert.equal((await call(await login('nisha@fynix.test'), 'PATCH', `/api/admin/users/${karan.id}`, { name: 'Hacked Name' })).status, 403);
  });
});

describe('changing category', () => {
  interface PersonRow {
    id: string;
    email: string;
    category: string | null;
    workspaceIds: string[];
  }
  async function person(cookie: string, email: string): Promise<PersonRow> {
    const list = ((await call(cookie, 'GET', '/api/admin/bootstrap')).body as unknown as { people: PersonRow[] }).people;
    const found = list.find((p) => p.email === email);
    assert.ok(found, `${email} should exist`);
    return found;
  }

  it('moves a salesperson to the other category and swaps their services', async () => {
    const aarav = await login('aarav@fynix.test');
    const rohan = await person(aarav, 'rohan@fynix.test');
    assert.equal(rohan.category, 'scale');
    // a service from the wrong category is refused, and nothing changes
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${rohan.id}`, { category: 'reach', workspaceIds: ['scale-website'] })).status, 400);
    assert.equal((await person(aarav, 'rohan@fynix.test')).category, 'scale');
    assert.ok((await person(aarav, 'rohan@fynix.test')).workspaceIds.length > 0, 'the old services are still there after a refused change');

    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${rohan.id}`, { category: 'reach', workspaceIds: ['reach-website'] })).status, 200);
    const moved = await person(aarav, 'rohan@fynix.test');
    assert.equal(moved.category, 'reach');
    assert.deepEqual(moved.workspaceIds, ['reach-website']);
    const boot = (await call(await login('rohan@fynix.test'), 'GET', '/api/sales/bootstrap')).body as unknown as { category: string; workspaces: { id: string }[] };
    assert.equal(boot.category, 'reach');
    assert.deepEqual(boot.workspaces.map((w) => w.id), ['reach-website']);
  });

  it('moves them back without picking services, leaving them with none to choose', async () => {
    const aarav = await login('aarav@fynix.test');
    const rohan = await person(aarav, 'rohan@fynix.test');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${rohan.id}`, { category: 'scale' })).status, 200);
    const back = await person(aarav, 'rohan@fynix.test');
    assert.equal(back.category, 'scale');
    assert.deepEqual(back.workspaceIds, []);
  });

  it('will not move someone who still owns leads', async () => {
    const aarav = await login('aarav@fynix.test');
    const aisha = await login('aisha@fynix.test');
    const boot = (await salesView(app, aisha)).body as unknown as { leads: { id: string }[]; workspaces: { id: string }[] };
    const lead = boot.leads[0];
    const workspaceId = boot.workspaces[0]?.id;
    assert.ok(lead && workspaceId);
    assert.equal((await call(aisha, 'POST', '/api/sales/claims', { leadId: lead.id, workspaceId })).status, 201);
    const row = await person(aarav, 'aisha@fynix.test');
    const blocked = await call(aarav, 'PATCH', `/api/admin/users/${row.id}`, { category: 'scale' });
    assert.equal(blocked.status, 409);
    assert.match(String(blocked.body['message']), /still owns 1 leads/);
    assert.equal((await person(aarav, 'aisha@fynix.test')).category, 'reach');
  });

  it('lets a manager switch between Scale, Reach and both, but keeps salespeople on one and superadmins out', async () => {
    const aarav = await login('aarav@fynix.test');
    const nisha = await person(aarav, 'nisha@fynix.test');
    assert.equal(nisha.category, null);
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${nisha.id}`, { category: 'scale' })).status, 200);
    assert.equal((await person(aarav, 'nisha@fynix.test')).category, 'scale');
    const leads = (await call(await login('nisha@fynix.test'), 'GET', '/api/manager/leads')).body as unknown as { leads: { category: string }[] };
    assert.ok(leads.leads.every((l) => l.category === 'scale'), 'the manager now only sees Scale');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${nisha.id}`, { category: 'both' })).status, 200);
    assert.equal((await person(aarav, 'nisha@fynix.test')).category, null);

    const karan = await person(aarav, 'karan@fynix.test');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${karan.id}`, { category: 'both' })).status, 400, 'a salesperson cannot be in both');
    const self = await person(aarav, 'aarav@fynix.test');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${self.id}`, { category: 'scale' })).status, 400, 'superadmins see both');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${karan.id}`, { category: 'moon' })).status, 400);
    assert.equal((await call(await login('nisha@fynix.test'), 'PATCH', `/api/admin/users/${karan.id}`, { category: 'scale' })).status, 403);
  });
});
