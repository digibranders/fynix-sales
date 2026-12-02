import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { one, openDb } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';

const PASSWORD = 'test-password-123';
let app: FastifyInstance;
let db: Db;

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie);
  return `ld_session=${cookie.value}`;
}

async function api(cookie: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) {
  return app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
}

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD);
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
});

after(async () => {
  await app.close();
  await db.close();
});

describe('invalid numbers and emails', () => {
  it('moves a number aside when it is marked invalid, offers it in the downloads, and puts it back when un-marked', async () => {
    const priya = await login('priya@fynix.test');
    const aarav = await login('aarav@fynix.test');
    const lead = await one<{ id: string; list_id: string; phone: string; emails: string }>(db, "SELECT id, list_id, phone, emails FROM leads WHERE name = 'Karun Paruthi'");
    assert.ok(lead);
    assert.equal(lead.phone, '+91 98201 12345');

    const claim = await api(priya, 'POST', '/api/sales/claims', { leadId: lead.id, workspaceId: 'scale-website' });
    assert.equal(claim.statusCode, 201, claim.body);
    const claimId = (JSON.parse(claim.body) as { id: string }).id;

    assert.equal((await api(priya, 'PATCH', `/api/sales/claims/${claimId}`, { status: 'Invalid Number' })).statusCode, 200);
    const cleared = await one<{ phone: string; personal_number: string; invalid_phone: string }>(db, 'SELECT phone, personal_number, invalid_phone FROM leads WHERE id = ?', [lead.id]);
    assert.deepEqual(cleared, { phone: '', personal_number: '', invalid_phone: '+91 98201 12345' });

    const invalid = await api(aarav, 'GET', `/api/admin/lists/${lead.list_id}/download?kind=invalid`);
    assert.equal(invalid.statusCode, 200);
    assert.match(String(invalid.headers['content-type']), /text\/csv/);
    assert.match(String(invalid.headers['content-disposition']), /invalid-numbers\.csv/);
    const invalidLines = invalid.body.trim().split('\n');
    assert.equal(invalidLines[0]?.endsWith('invalid,marked_by,marked_on'), true);
    assert.equal(invalidLines.length, 2, 'only the one marked lead');
    assert.ok(invalidLines[1]?.includes('Karun Paruthi') && invalidLines[1].includes('+91 98201 12345') && invalidLines[1].includes('Phone'));
    assert.ok(invalidLines[1]?.includes('Priya Sharma'), 'says who marked it');

    const clean = await api(aarav, 'GET', `/api/admin/lists/${lead.list_id}/download?kind=clean`);
    assert.equal(clean.statusCode, 200);
    assert.ok(!clean.body.includes('Karun Paruthi'), 'a lead with an invalid number is left out');
    assert.ok(clean.body.includes('Rohit Singhania'), 'the others stay');
    assert.ok(clean.body.split('\n')[0]?.startsWith('name,place_id,main_category,category'), 'uses the importer column names');

    const list = (JSON.parse((await api(aarav, 'GET', '/api/admin/bootstrap')).body) as { lists: { id: string; invalidCount: number }[] }).lists.find((l) => l.id === lead.list_id);
    assert.equal(list?.invalidCount, 1);

    assert.equal((await api(priya, 'PATCH', `/api/sales/claims/${claimId}`, { status: 'Follow Up' })).statusCode, 200);
    const back = await one<{ phone: string; invalid_phone: string; phone_invalid_at: number | null }>(db, 'SELECT phone, invalid_phone, phone_invalid_at FROM leads WHERE id = ?', [lead.id]);
    assert.deepEqual(back, { phone: '+91 98201 12345', invalid_phone: '', phone_invalid_at: null });
    assert.equal((await api(aarav, 'GET', `/api/admin/lists/${lead.list_id}/download?kind=invalid`)).body.trim().split('\n').length, 1, 'nothing invalid any more');
  });

  it('blanks an invalid email in the cleaned list but keeps the lead, and lists it as invalid', async () => {
    const priya = await login('priya@fynix.test');
    const aarav = await login('aarav@fynix.test');
    const lead = await one<{ id: string; list_id: string }>(db, "SELECT id, list_id FROM leads WHERE name = 'Rohit Singhania'");
    assert.ok(lead);
    const claim = JSON.parse((await api(priya, 'POST', '/api/sales/claims', { leadId: lead.id, workspaceId: 'scale-website' })).body) as { id: string };
    assert.equal((await api(priya, 'PATCH', `/api/sales/claims/${claim.id}`, { status: 'Invalid Email' })).statusCode, 200);
    const clean = (await api(aarav, 'GET', `/api/admin/lists/${lead.list_id}/download?kind=clean`)).body;
    const line = clean.split('\n').find((l) => l.startsWith('Rohit Singhania'));
    assert.ok(line, 'the lead stays');
    /* Scale rows use the email as their ID, so it still appears once there; the emails column itself must be blank. */
    assert.equal(line.split('rohit@finlytics.io').length - 1, 1, 'its bad email is blank in the emails column');
    const invalid = (await api(aarav, 'GET', `/api/admin/lists/${lead.list_id}/download?kind=invalid`)).body;
    assert.ok(invalid.includes('rohit@finlytics.io') && invalid.includes('Email'));
  });

  it('keeps the downloads to the superadmin and checks the request', async () => {
    const priya = await login('priya@fynix.test');
    const aarav = await login('aarav@fynix.test');
    const listId = (await one<{ id: string }>(db, 'SELECT id FROM lists LIMIT 1'))?.id ?? '';
    assert.equal((await api(priya, 'GET', `/api/admin/lists/${listId}/download?kind=clean`)).statusCode, 403);
    assert.equal((await api(aarav, 'GET', `/api/admin/lists/${listId}/download?kind=other`)).statusCode, 400);
    assert.equal((await api(aarav, 'GET', '/api/admin/lists/nope/download?kind=clean')).statusCode, 404);
  });
});
