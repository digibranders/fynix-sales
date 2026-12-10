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
let cookie = '';
let claimId = '';

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD);
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
  const signedIn = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'priya@fynix.test', password: PASSWORD } });
  cookie = `ld_session=${signedIn.cookies.find((c) => c.name === 'ld_session')?.value ?? ''}`;
  const lead = await one<{ id: string }>(db, "SELECT id FROM leads WHERE name = 'Karun Paruthi'");
  assert.ok(lead);
  const claim = await app.inject({ method: 'POST', url: '/api/sales/claims', headers: { cookie }, payload: { leadId: lead.id, workspaceId: 'scale-website' } });
  assert.equal(claim.statusCode, 201, claim.body);
  claimId = claim.json<{ id: string }>().id;
});

after(async () => {
  await app.close();
  await db.close();
});

const post = (text: string, stage = 'Follow Up') => app.inject({ method: 'POST', url: `/api/sales/claims/${claimId}/notes`, headers: { cookie }, payload: { text, stage } });
const saved = async (text: string) => (await all(db, 'SELECT id FROM notes WHERE claim_id = ? AND text = ?', [claimId, text])).length;

describe('a note sent twice', () => {
  it('is saved once when the same note is sent again shortly after, and both calls succeed', async () => {
    assert.equal((await post('need to share details')).statusCode, 201);
    const again = await post('need to share details');
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(await saved('need to share details'), 1);
  });

  it('is saved once when both copies arrive together', async () => {
    await Promise.all([post('sent together'), post('sent together')]);
    assert.equal(await saved('sent together'), 1);
  });

  it('keeps notes that differ in wording or stage', async () => {
    await post('call back');
    await post('call back tomorrow');
    await post('call back', 'Meeting');
    assert.equal(await saved('call back'), 2);
    assert.equal(await saved('call back tomorrow'), 1);
  });

  it('keeps the same words written again later', async () => {
    await post('did not pick');
    await run(db, 'UPDATE notes SET at = at - ? WHERE claim_id = ? AND text = ?', [11 * 60_000, claimId, 'did not pick']);
    assert.equal((await post('did not pick')).statusCode, 201);
    assert.equal(await saved('did not pick'), 2);
  });
});
