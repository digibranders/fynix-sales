import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { one, openDb } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';
import { atLatest, callRange, callsNote, periodRange, stepCalls, workIn } from '../web-src/sales/calls.js';

const at = (day: number, hour = 12): number => new Date(2026, 11, day, hour).getTime();

describe('the KPI periods', () => {
  const now = new Date(2026, 11, 16, 15, 30); /* a Wednesday */

  it('covers today, the week from Monday, and the month', () => {
    assert.deepEqual(periodRange('today', '', '', now), { since: at(16, 0), until: at(17, 0) });
    assert.deepEqual(periodRange('week', '', '', now), { since: at(14, 0), until: at(17, 0) });
    assert.deepEqual(periodRange('month', '', '', now), { since: at(1, 0), until: at(17, 0) });
  });

  it('covers both ends of a custom range, in either order', () => {
    const wanted = { since: at(3, 0), until: at(6, 0) };
    assert.deepEqual(periodRange('custom', '2026-12-03', '2026-12-05', now), wanted);
    assert.deepEqual(periodRange('custom', '2026-12-05', '2026-12-03', now), wanted);
  });

  it('falls back to today while a custom date is missing', () => {
    assert.deepEqual(periodRange('custom', '', '', now), { since: at(16, 0), until: at(17, 0) });
  });
});

describe('the Today, This week and This month control on Assigned', () => {
  const now = new Date(2026, 11, 16, 15, 30); /* Wednesday 16 December */

  it('covers the current period, or an earlier one in full', () => {
    assert.deepEqual(callRange('today', '', now), { since: at(16, 0), until: at(17, 0) });
    assert.deepEqual(callRange('date', '2026-12-03', now), { since: at(3, 0), until: at(4, 0) });
    assert.deepEqual(callRange('week', '', now), { since: at(14, 0), until: at(17, 0) });
    assert.deepEqual(callRange('week', '2026-12-09', now), { since: at(7, 0), until: at(14, 0) });
    assert.deepEqual(callRange('month', '2026-11-01', now), { since: new Date(2026, 10, 1).getTime(), until: at(1, 0) });
  });

  it('steps a day, a week or a month, and stops at the current one', () => {
    assert.deepEqual(stepCalls('today', '', -1, now), { view: 'date', date: '2026-12-15' });
    assert.deepEqual(stepCalls('date', '2026-12-15', 1, now), { view: 'today', date: '' });
    assert.deepEqual(stepCalls('today', '', 1, now), { view: 'today', date: '' });
    assert.deepEqual(stepCalls('week', '', -1, now), { view: 'week', date: '2026-12-07' });
    assert.deepEqual(stepCalls('week', '2026-12-07', 1, now), { view: 'week', date: '' });
    assert.deepEqual(stepCalls('month', '', -1, now), { view: 'month', date: '2026-11-01' });
    assert.deepEqual(stepCalls('month', '2026-11-01', 1, now), { view: 'month', date: '' });
  });

  it('knows when there is nothing later to step to', () => {
    assert.equal(atLatest('today', ''), true);
    assert.equal(atLatest('week', ''), true);
    assert.equal(atLatest('week', '2026-12-07'), false);
    assert.equal(atLatest('date', '2026-12-03'), false);
  });

  it('says in words what is on screen', () => {
    assert.equal(callsNote('today', '', now), 'Wed 16 Dec');
    assert.equal(callsNote('date', '2026-12-03', now), 'Thu 3 Dec');
    assert.equal(callsNote('week', '', now), '14 Dec to 16 Dec');
    assert.equal(callsNote('week', '2026-12-09', now), '7 Dec to 13 Dec');
    assert.equal(callsNote('month', '2026-11-01', now), 'November 2026');
  });
});

describe('the work done on a lead in a period', () => {
  const claim = {
    calls: [at(14), at(16, 10), at(16, 11)],
    history: [{ s: 'New', t: at(10) }, { s: 'Follow Up', t: at(16, 12) }],
    comments: [
      { by: 'me', at: at(16, 13), text: 'Call back Friday', stage: 'Follow Up' },
      { by: 'sys', at: at(16, 14), text: 'Verified', stage: 'Follow Up' },
    ],
  };

  it('counts the calls and keeps the latest own note', () => {
    assert.deepEqual(workIn(claim, 'me', at(16, 0), at(17, 0)), { calls: 2, note: 'Call back Friday', updated: true });
  });

  it('keeps a call with nothing written after it', () => {
    assert.deepEqual(workIn(claim, 'me', at(14, 0), at(15, 0)), { calls: 1, note: '', updated: false });
  });

  it('does not treat assigning the lead as an update', () => {
    assert.equal(workIn(claim, 'me', at(10, 0), at(11, 0)), null);
  });

});

describe('recording a Call tap', () => {
  const PASSWORD = 'test-password-123';
  let app: FastifyInstance;
  let db: Db;
  let cookie = '';
  let otherCookie = '';
  let claimId = '';

  const signIn = async (email: string): Promise<string> => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
    return `ld_session=${res.cookies.find((c) => c.name === 'ld_session')?.value ?? ''}`;
  };
  const tap = (as: string) => app.inject({ method: 'POST', url: `/api/sales/claims/${claimId}/calls`, headers: { cookie: as } });
  const callsSent = async (): Promise<number[] | undefined> => {
    const boot = await app.inject({ method: 'GET', url: '/api/sales/bootstrap', headers: { cookie } });
    const leads = boot.json<{ leads: { work: Record<string, { id: string; calls: number[] }> }[] }>().leads;
    return leads.flatMap((l) => Object.values(l.work)).find((w) => w.id === claimId)?.calls;
  };

  before(async () => {
    db = await openDb(':memory:');
    await seedDatabase(db, PASSWORD);
    app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
    cookie = await signIn('priya@fynix.test');
    const other = await one<{ email: string }>(db, "SELECT email FROM users WHERE role = 'sales' AND email <> 'priya@fynix.test' LIMIT 1");
    assert.ok(other);
    otherCookie = await signIn(other.email);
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

  it('saves the tap and sends it back with the lead', async () => {
    assert.deepEqual(await callsSent(), []);
    assert.equal((await tap(cookie)).statusCode, 200);
    assert.equal((await callsSent())?.length, 1);
  });

  it('saves a double tap once', async () => {
    assert.equal((await tap(cookie)).statusCode, 200);
    assert.equal((await callsSent())?.length, 1);
  });

  it('refuses a tap on someone else’s lead, or when signed out', async () => {
    assert.ok((await tap(otherCookie)).statusCode >= 403);
    assert.equal((await tap('')).statusCode, 401);
    assert.equal((await callsSent())?.length, 1);
  });
});
