import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { openDb, run } from '../src/db.js';
import { parseLeadsCsv } from '../src/importer.js';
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

async function get(cookie: string, url: string) {
  const res = await app.inject({ method: 'GET', url, headers: { cookie } });
  return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as Record<string, unknown>) : {} };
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

describe('the main category of an imported lead', () => {
  it('is read from the main_category column, tidied, and empty when the file has none', () => {
    const csv = ['title,place_id,main_category,category', 'Shop A,a1,  Fashion &   apparel ,Clothing store', 'Shop B,b1,,Salon'].join('\n');
    const parsed = parseLeadsCsv(csv);
    assert.equal(parsed.leads.find((l) => l.name === 'Shop A')?.mainCategory, 'Fashion & apparel');
    assert.equal(parsed.leads.find((l) => l.name === 'Shop B')?.mainCategory, '');
    assert.equal(parseLeadsCsv('title,place_id\nShop C,c1').leads[0]?.mainCategory, '');
  });
});

describe('the admin main-category filter', () => {
  it('lists the categories in use with counts, and filters the leads by one', async () => {
    const aarav = await login('aarav@fynix.test');
    await run(db, "UPDATE leads SET main_category = 'Fashion & apparel' WHERE id IN (SELECT id FROM leads ORDER BY id LIMIT 5)");
    await run(db, "UPDATE leads SET main_category = 'Beauty & cosmetics' WHERE id IN (SELECT id FROM leads ORDER BY id DESC LIMIT 3)");

    const cats = (await get(aarav, '/api/admin/leads/categories')).body as { categories: { label: string; count: number }[]; untagged: number };
    assert.deepEqual(cats.categories, [{ label: 'Beauty & cosmetics', count: 3 }, { label: 'Fashion & apparel', count: 5 }]);
    assert.ok(cats.untagged > 0);

    const fashion = (await get(aarav, '/api/admin/leads?main=' + encodeURIComponent('Fashion & apparel'))).body as { total: number };
    assert.equal(fashion.total, 5);
    const none = (await get(aarav, '/api/admin/leads?main=__none')).body as { total: number };
    const all = (await get(aarav, '/api/admin/leads')).body as { total: number };
    assert.equal(none.total, all.total - 8, 'not tagged is everything else');
    assert.equal(((await get(aarav, '/api/admin/leads?main=Nothing')).body as { total: number }).total, 0);
  });

  it('counts only the chosen category (Scale or Reach) and is for the superadmin only', async () => {
    const aarav = await login('aarav@fynix.test');
    const priya = await login('priya@fynix.test');
    const scale = (await get(aarav, '/api/admin/leads/categories?category=scale')).body as { categories: { count: number }[]; untagged: number };
    const reach = (await get(aarav, '/api/admin/leads/categories?category=reach')).body as { categories: { count: number }[]; untagged: number };
    const all = (await get(aarav, '/api/admin/leads/categories')).body as { categories: { count: number }[]; untagged: number };
    const sum = (b: { categories: { count: number }[]; untagged: number }): number => b.categories.reduce((n, c) => n + c.count, 0) + b.untagged;
    assert.equal(sum(scale) + sum(reach), sum(all));
    assert.equal((await get(priya, '/api/admin/leads/categories')).status, 403);
  });
});
