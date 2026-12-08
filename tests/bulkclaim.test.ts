import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { all, one, openDb, run } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';

const PASSWORD = 'test-password-123';
let app: FastifyInstance;
let db: Db;
let aisha = '';
let aishaId = '';
let workspaceId = '';
let pool: string[] = [];

interface Body {
  claims: { leadId: string; claim: { id: string; owner: string; status: string; comments: { text: string }[] } }[];
  gone: string[];
}

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie);
  return `ld_session=${cookie.value}`;
}

async function take(payload: Record<string, unknown>, cookie = aisha): Promise<{ status: number; body: Body }> {
  const res = await app.inject({ method: 'POST', url: '/api/sales/claims/bulk', headers: { cookie }, payload: { workspaceId, ...payload } });
  return { status: res.statusCode, body: JSON.parse(res.body) as Body };
}

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD);
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
  aisha = await login('aisha@fynix.test');
  aishaId = (await one<{ id: string }>(db, "SELECT id FROM users WHERE email = 'aisha@fynix.test'"))?.id ?? '';
  workspaceId = (await one<{ id: string }>(db, "SELECT w.id FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id WHERE m.user_id = ? AND w.key = 'website'", [aishaId]))?.id ?? '';
  assert.ok(aishaId && workspaceId);
});

beforeEach(async () => {
  await run(db, 'DELETE FROM claims');
  pool = (await all<{ id: string }>(db, 'SELECT l.id FROM leads l JOIN workspace_lists wl ON wl.list_id = l.list_id WHERE wl.workspace_id = ? ORDER BY l.id', [workspaceId])).map((r) => r.id);
  assert.ok(pool.length >= 4);
});

after(async () => {
  await app.close();
  await db.close();
});

describe('a salesperson taking several leads at once', () => {
  it('gets them all, each as a normal new claim', async () => {
    const ids = pool.slice(0, 3);
    const res = await take({ leadIds: ids });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.gone, []);
    assert.deepEqual(res.body.claims.map((c) => c.leadId).sort(), [...ids].sort());
    for (const { claim } of res.body.claims) {
      assert.equal(claim.owner, aishaId);
      assert.equal(claim.status, 'New');
      assert.ok(claim.comments.some((c) => c.text.startsWith('Assigned to Aisha Khan for ')));
    }
    const log = await one<{ n: number | string }>(db, "SELECT COUNT(*) AS n FROM activity WHERE text = 'Aisha Khan claimed 3 leads'");
    assert.equal(Number(log?.n), 1);
  });

  it('never takes a lead someone else already has, and says which ones were gone', async () => {
    const [free, held] = pool as [string, string];
    await run(db, "INSERT INTO users (id, name, email, password_hash, role, category, active, created_at) VALUES ('rival', 'Rival', 'rival@fynix.test', 'x', 'sales', 'reach', 1, 0) ON CONFLICT DO NOTHING");
    await run(db, "INSERT INTO claims (id, lead_id, workspace_id, owner_id, status, last_activity_at, created_at) VALUES ('rival-claim', ?, ?, 'rival', 'Meeting', 0, 0)", [held, workspaceId]);
    const res = await take({ leadIds: [free, held, 'no-such-lead'], move: true });
    assert.deepEqual(res.body.claims.map((c) => c.leadId), [free]);
    assert.deepEqual(res.body.gone.sort(), [held, 'no-such-lead'].sort());
    assert.equal((await one<{ owner_id: string }>(db, "SELECT owner_id FROM claims WHERE id = 'rival-claim'"))?.owner_id, 'rival');
  });

  it('takes at most 50 at a time', async () => {
    assert.equal((await take({ leadIds: Array.from({ length: 51 }, (_, i) => `x${i}`) })).status, 400);
    assert.equal((await take({ leadIds: [] })).status, 400);
  });

  it('is offered to Reach salespeople only', async () => {
    const scale = await login('priya@fynix.test');
    assert.equal((await take({ leadIds: ['any'], workspaceId: 'scale-website' }, scale)).status, 403);
  });

  it('refuses a service they do not work in, and anyone who is not a salesperson', async () => {
    assert.equal((await take({ leadIds: [pool[0]], workspaceId: 'scale-website' })).status, 404);
    assert.equal((await take({ leadIds: [pool[0]] }, await login('aarav@fynix.test'))).status, 403);
  });
});
