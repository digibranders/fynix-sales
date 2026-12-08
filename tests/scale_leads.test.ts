import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { openDb, run } from '../src/db.js';
import { sampleScaleCsv, seedDatabase } from '../src/seed.js';
import { parseLeadsCsv } from '../src/importer.js';
import { LEAD_COLUMNS } from '../src/domain.js';
import { salesView } from './helpers/salesview.js';

const PASSWORD = 'test-password-123';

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

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD); // uses sampleScaleCsv() by default
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
});

after(async () => {
  await app.close();
  await db.close();
});

describe('Scale B2B leads data & views', () => {
  it('parses Scale CSV format with Karun Paruthi and company details', () => {
    const csv = sampleScaleCsv();
    const result = parseLeadsCsv(csv);
    assert.ok(result.leads.length >= 10);
    const karun = result.leads.find((l) => l.name === 'Karun Paruthi');
    assert.ok(karun);
    assert.equal(karun.name, 'Karun Paruthi');
    assert.equal(karun.company, 'WeRoute Solutions');
    assert.equal(karun.jobTitle, 'Co-Founder');
    assert.equal(karun.emails[0], 'kp@weroute.ai');
    assert.equal(karun.personalNumber, '+91 98201 12345');
    assert.equal(karun.city, 'Bengaluru');
    assert.ok(karun.keywords.includes('manpower'));
    assert.equal(karun.linkedinUrl, 'https://www.linkedin.com/in/karun-paruthi');
  });

  it('exposes Scale B2B fields to Scale salesperson via bootstrap', async () => {
    const priya = await login('priya@fynix.test');
    const res = await salesView(app, priya);
    assert.equal(res.status, 200);
    assert.equal(res.body['category'], 'scale');

    const leads = res.body['leads'] as Array<Record<string, unknown>>;
    assert.ok(leads.length > 0);
    const karun = leads.find((l) => l['name'] === 'Karun Paruthi');
    assert.ok(karun, 'Karun Paruthi should be in Scale leads');
    assert.equal(karun['company'], 'WeRoute Solutions');
    assert.equal(karun['title'], 'Co-Founder');
    assert.equal(karun['personalNumber'], '+91 98201 12345');
    assert.ok((karun['email'] as string[]).includes('kp@weroute.ai'));
    assert.ok(String(karun['keywords']).includes('manpower'));
    assert.equal(karun['linkedin'], 'https://www.linkedin.com/in/karun-paruthi');
  });

  it('preserves Reach local store leads for Reach salesperson', async () => {
    const aisha = await login('aisha@fynix.test');
    const res = await salesView(app, aisha);
    assert.equal(res.status, 200);
    assert.equal(res.body['category'], 'reach');

    const leads = res.body['leads'] as Array<Record<string, unknown>>;
    assert.ok(leads.length > 0);
    assert.ok(leads.every((l) => String(l['name']).startsWith('Sample')));
  });

  it('returns company and title in Admin leads API when viewing Scale category', async () => {
    const aarav = await login('aarav@fynix.test');
    const res = await call(aarav, 'GET', '/api/admin/leads?category=scale');
    assert.equal(res.status, 200);

    const leads = res.body['leads'] as Array<Record<string, unknown>>;
    assert.ok(leads.length > 0);
    const karun = leads.find((l) => l['name'] === 'Karun Paruthi');
    assert.ok(karun);
    assert.equal(karun['company'], 'WeRoute Solutions');
    assert.equal(karun['jobTitle'], 'Co-Founder');
    assert.equal(karun['personalNumber'], '+91 98201 12345');
  });

  it('lets the admin list only leads that have a phone, email or website', async () => {
    const aarav = await login('aarav@fynix.test');
    const names = async (qs: string): Promise<string[]> => {
      const res = await call(aarav, 'GET', '/api/admin/leads?category=scale&q=Karun' + qs);
      assert.equal(res.status, 200);
      return (res.body['leads'] as Array<{ name: string }>).map((l) => l.name);
    };
    assert.deepEqual(await names('&has=phone,email,website'), ['Karun Paruthi']);
    await run(db, "UPDATE leads SET phone = '', personal_number = '' WHERE name = 'Karun Paruthi'");
    assert.deepEqual(await names('&has=phone'), [], 'no phone at all');
    assert.deepEqual(await names('&has=email'), ['Karun Paruthi']);
    await run(db, "UPDATE leads SET emails = '[]', website = '' WHERE name = 'Karun Paruthi'");
    assert.deepEqual(await names('&has=email'), []);
    assert.deepEqual(await names('&has=website'), []);
    assert.deepEqual(await names(''), ['Karun Paruthi'], 'no filter lists everyone');
    assert.deepEqual(await names('&has=bogus'), ['Karun Paruthi'], 'unknown details are ignored');
  });

  it('lists 20 leads per page for the admin, and the next page continues from there', async () => {
    const aarav = await login('aarav@fynix.test');
    const cols = LEAD_COLUMNS.filter((c) => c !== 'id' && c !== 'external_id').join(', ');
    for (let n = 0; n < 12; n++) {
      await run(db, `INSERT INTO leads (id, external_id, ${cols}) SELECT md5(random()::text || ?), md5(random()::text || ?), ${cols} FROM leads LIMIT 10`, [String(n), String(n)]);
    }
    const page1 = await call(aarav, 'GET', '/api/admin/leads?page=1');
    assert.equal(page1.status, 200);
    assert.equal(page1.body['pageSize'], 20);
    const total = Number(page1.body['total']);
    const first = page1.body['leads'] as Array<{ id: string }>;
    assert.equal(first.length, Math.min(total, 20));
    assert.ok(total > 20, 'there are enough leads to need a second page');
    const page2 = (await call(aarav, 'GET', '/api/admin/leads?page=2')).body['leads'] as Array<{ id: string }>;
    assert.ok(page2.length > 0);
    assert.ok(page2.every((l) => !first.some((f) => f.id === l.id)), 'no lead repeats on the next page');
  });
});
