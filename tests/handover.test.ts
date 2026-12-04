import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { all, one, openDb, run } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';

const PASSWORD = 'test-password-123';
const CSV = [
  'title,category,address,phone,website,place_id',
  ...Array.from({ length: 120 }, (_, i) => `Shop ${i + 1},Jewelry store,"Khar West, Mumbai",98200${String(10000 + i)},,p${i + 1}`),
].join('\n');

let app: FastifyInstance;
let db: Db;

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie);
  return `ld_session=${cookie.value}`;
}

async function call(cookie: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) {
  const res = await app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
  return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as Record<string, unknown>) : {} };
}

const idOf = async (email: string): Promise<string> => String((await one<{ id: string }>(db, 'SELECT id FROM users WHERE email = ?', [email]))?.id);

/** Adds a throwaway salesperson to the given services, so each test can remove someone without touching the seeded team. */
let counter = 0;
async function newSeller(category: 'scale' | 'reach', workspaces: string[]): Promise<{ id: string; email: string; cookie: string }> {
  counter += 1;
  const id = `temp-seller-${counter}`;
  const email = `temp${counter}@fynix.test`;
  const hash = (await one<{ password_hash: string }>(db, "SELECT password_hash FROM users WHERE email = 'priya@fynix.test'"))?.password_hash ?? '';
  await run(db, "INSERT INTO users (id, name, email, password_hash, role, category, active, must_change_password, created_at, last_login_at) VALUES (?, ?, ?, ?, 'sales', ?, 1, 0, 1, 1)", [id, `Temp Seller ${counter}`, email, hash, category]);
  for (const w of workspaces) await run(db, 'INSERT INTO workspace_members (workspace_id, user_id) VALUES (?, ?)', [w, id]);
  return { id, email, cookie: await login(email) };
}

/** Gives the person a lead in a service, at a stage, with a note, the way they would have worked it. */
async function giveLead(seller: { cookie: string }, workspaceId: string, status = 'New'): Promise<string> {
  const boot = (await call(seller.cookie, 'GET', '/api/sales/bootstrap')).body as { leads: { id: string; open: string[] }[] };
  const lead = boot.leads.find((l) => l.open.includes(workspaceId));
  assert.ok(lead, 'a free lead');
  const claimed = await call(seller.cookie, 'POST', '/api/sales/claims', { leadId: lead.id, workspaceId });
  const id = String(claimed.body['id']);
  if (status !== 'New') await call(seller.cookie, 'PATCH', `/api/sales/claims/${id}`, status === 'Follow Up' ? { status, next: '2030-01-15' } : { status });
  await call(seller.cookie, 'POST', `/api/sales/claims/${id}/notes`, { text: 'Spoke to the owner.', stage: status });
  return id;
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

describe('removing someone who still owns leads', () => {
  it('is refused until the admin chooses what happens to the leads', async () => {
    const aarav = await login('aarav@fynix.test');
    const leaver = await newSeller('scale', ['scale-website']);
    await giveLead(leaver, 'scale-website');
    const refused = await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}`);
    assert.equal(refused.status, 409);
    assert.match(String(refused.body['message']), /Choose to reassign/);
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${leaver.id}`, { active: false })).status, 409);
    assert.ok(await one(db, 'SELECT 1 AS x FROM users WHERE id = ?', [leaver.id]), 'still there');
    assert.equal(Number((await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM claims WHERE owner_id = ?', [leaver.id]))?.n), 1);
  });

  it('can release every lead at once and delete the person', async () => {
    const aarav = await login('aarav@fynix.test');
    const leaver = await newSeller('scale', ['scale-website']);
    await giveLead(leaver, 'scale-website');
    await giveLead(leaver, 'scale-website', 'Follow Up');
    await giveLead(leaver, 'scale-website', 'Won');
    const done = await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=release`);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await all(db, 'SELECT id FROM users WHERE id = ?', [leaver.id])).length, 0);
    assert.equal((await all(db, 'SELECT id FROM claims WHERE owner_id = ?', [leaver.id])).length, 0);
    const log = (await all<{ text: string }>(db, 'SELECT text FROM activity ORDER BY at DESC, id DESC LIMIT 2')).map((r) => r.text);
    assert.ok(log.some((t) => t.includes('released 3 leads from Temp Seller')), log.join(' | '));
    // the released leads are free for someone else to claim
    const other = await newSeller('scale', ['scale-website']);
    const boot = (await call(other.cookie, 'GET', '/api/sales/bootstrap')).body as { leads: { open: string[] }[] };
    assert.ok(boot.leads.filter((l) => l.open.includes('scale-website')).length >= 3);
  });

  it('can give every lead to someone else, keeping stage, history and notes, and then delete the person', async () => {
    const aarav = await login('aarav@fynix.test');
    const leaver = await newSeller('scale', ['scale-website']);
    const taker = await newSeller('scale', ['scale-website', 'scale-seo']);
    const a = await giveLead(leaver, 'scale-website', 'Follow Up');
    const b = await giveLead(leaver, 'scale-website', 'Won');
    const done = await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign&to=${taker.id}`);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await all(db, 'SELECT id FROM users WHERE id = ?', [leaver.id])).length, 0);
    const claims = await all<{ id: string; owner_id: string; status: string; next_follow_up: string | null }>(db, 'SELECT id, owner_id, status, next_follow_up FROM claims WHERE id IN (?, ?) ORDER BY id', [a, b].sort());
    assert.equal(claims.length, 2);
    assert.ok(claims.every((c) => c.owner_id === taker.id), 'both moved');
    assert.equal(claims.find((c) => c.id === a)?.status, 'Follow Up');
    assert.equal(claims.find((c) => c.id === a)?.next_follow_up, '2030-01-15');
    assert.equal(claims.find((c) => c.id === b)?.status, 'Won');
    const notes = await all<{ text: string; system: number }>(db, 'SELECT text, system FROM notes WHERE claim_id = ? ORDER BY id', [a]);
    assert.ok(notes.some((n) => n.system === 0 && n.text === 'Spoke to the owner.'), 'their own note is kept');
    assert.ok(notes.some((n) => n.system === 1 && /^Reassigned from Temp Seller \d+ to Temp Seller \d+\.$/.test(n.text)), 'a line says who it came from');
    const events = await all(db, 'SELECT status FROM claim_events WHERE claim_id = ?', [b]);
    assert.ok(events.length >= 2, 'stage history is kept');
    const mine = (await call(taker.cookie, 'GET', '/api/sales/bootstrap')).body as { leads: { work: Record<string, { owner: string }> }[] };
    assert.ok(mine.leads.filter((l) => Object.values(l.work).some((w) => w.owner === taker.id)).length >= 2, 'the new owner sees them');
  });

  it('can reassign when deactivating, which keeps the person but signs them out and moves the leads', async () => {
    const aarav = await login('aarav@fynix.test');
    const leaver = await newSeller('scale', ['scale-website']);
    const taker = await newSeller('scale', ['scale-website']);
    await giveLead(leaver, 'scale-website');
    const done = await call(aarav, 'PATCH', `/api/admin/users/${leaver.id}`, { active: false, leads: { mode: 'reassign', to: taker.id } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const row = await one<{ active: number }>(db, 'SELECT active FROM users WHERE id = ?', [leaver.id]);
    assert.equal(row?.active, 0);
    assert.equal(Number((await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM claims WHERE owner_id = ?', [taker.id]))?.n), 1);
    assert.equal((await call(leaver.cookie, 'GET', '/api/sales/bootstrap')).status, 401, 'signed out');
  });

  it('can release when deactivating', async () => {
    const aarav = await login('aarav@fynix.test');
    const leaver = await newSeller('scale', ['scale-website']);
    await giveLead(leaver, 'scale-website');
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${leaver.id}`, { active: false, leads: { mode: 'release' } })).status, 200);
    assert.equal((await all(db, 'SELECT id FROM claims WHERE owner_id = ?', [leaver.id])).length, 0);
    assert.equal((await one<{ active: number }>(db, 'SELECT active FROM users WHERE id = ?', [leaver.id]))?.active, 0);
  });

  it('refuses a new owner who cannot take them, and changes nothing', async () => {
    const aarav = await login('aarav@fynix.test');
    const leaver = await newSeller('scale', ['scale-website', 'scale-seo']);
    await giveLead(leaver, 'scale-website');
    const inSeo = await giveLead(leaver, 'scale-website');
    await run(db, "UPDATE claims SET workspace_id = 'scale-seo' WHERE id = ?", [inSeo]);
    const websiteOnly = await newSeller('scale', ['scale-website']);
    const noOne = await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign&to=${websiteOnly.id}`);
    assert.equal(noOne.status, 409);
    assert.match(String(noOne.body['message']), /is not in .*SEO/i);
    const reach = await newSeller('reach', ['reach-website']);
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign&to=${reach.id}`)).status, 400, 'other category');
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign&to=${leaver.id}`)).status, 400, 'themselves');
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign&to=nobody`)).status, 400, 'someone who does not exist');
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign`)).status, 400, 'no one named');
    await run(db, 'UPDATE users SET active = 0 WHERE id = ?', [websiteOnly.id]);
    const eligible = await newSeller('scale', ['scale-website', 'scale-seo']);
    await run(db, 'UPDATE users SET active = 0 WHERE id = ?', [eligible.id]);
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${leaver.id}?leads=reassign&to=${eligible.id}`)).status, 400, 'a deactivated person');
    assert.ok(await one(db, 'SELECT 1 AS x FROM users WHERE id = ?', [leaver.id]), 'still there');
    assert.equal(Number((await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM claims WHERE owner_id = ?', [leaver.id]))?.n), 2, 'nothing moved');
  });

  it('is for superadmins only, and never for your own account', async () => {
    const leaver = await newSeller('scale', ['scale-website']);
    await giveLead(leaver, 'scale-website');
    assert.equal((await call(await login('nisha@fynix.test'), 'DELETE', `/api/admin/users/${leaver.id}?leads=release`)).status, 403);
    assert.equal((await call(leaver.cookie, 'DELETE', `/api/admin/users/${leaver.id}?leads=release`)).status, 403);
    const aarav = await login('aarav@fynix.test');
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${await idOf('aarav@fynix.test')}?leads=release`)).status, 400);
  });

  it('works as before for someone with no leads, and ignores a choice nobody needs', async () => {
    const aarav = await login('aarav@fynix.test');
    const idle = await newSeller('scale', ['scale-website']);
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${idle.id}`)).status, 200);
    const idle2 = await newSeller('scale', ['scale-website']);
    assert.equal((await call(aarav, 'DELETE', `/api/admin/users/${idle2.id}?leads=release`)).status, 200);
    const idle3 = await newSeller('scale', ['scale-website']);
    assert.equal((await call(aarav, 'PATCH', `/api/admin/users/${idle3.id}`, { active: false })).status, 200);
  });

  it('tells the admin page how many leads each person owns, and where', async () => {
    const aarav = await login('aarav@fynix.test');
    const worker = await newSeller('scale', ['scale-website', 'scale-seo']);
    await giveLead(worker, 'scale-website', 'Won');
    await giveLead(worker, 'scale-website');
    const boot = (await call(aarav, 'GET', '/api/admin/bootstrap')).body as { people: { id: string; owned: number; ownedPaid: number; ownedWorkspaceIds: string[] }[] };
    const me = boot.people.find((p) => p.id === worker.id);
    assert.equal(me?.owned, 2);
    assert.equal(me?.ownedPaid, 1);
    assert.deepEqual(me?.ownedWorkspaceIds, ['scale-website']);
  });
});
