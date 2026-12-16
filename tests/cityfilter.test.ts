import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { all, openDb, run } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';

const PASSWORD = 'test-password-123';
const SERVICE = 'reach-website';
let app: FastifyInstance;
let db: Db;
let cookie = '';

interface Page { total: number; leads: { name: string; city: string }[] }
interface Facets { states: Record<string, number>; cities: Record<string, Record<string, number>> }

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD);
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'aisha@fynix.test', password: PASSWORD } });
  cookie = `ld_session=${res.cookies.find((c) => c.name === 'ld_session')?.value ?? ''}`;
  const ids = (await all<{ id: string }>(db, "SELECT id FROM leads WHERE name LIKE 'Sample %' ORDER BY name LIMIT 8")).map((r) => r.id);
  const place = async (from: number, to: number, state: string, city: string): Promise<void> => {
    for (const id of ids.slice(from, to)) await run(db, 'UPDATE leads SET state_name = ?, city = ? WHERE id = ?', [state, city, id]);
  };
  await place(0, 3, 'Maharashtra', 'Nagpur');
  await place(3, 5, 'Maharashtra', 'Nashik');
  await place(5, 6, 'Karnataka', 'Mysuru');
  /* a city of the same name in another state must not be mixed in */
  await place(6, 7, 'Karnataka', 'Nagpur');
  await place(7, 8, 'Maharashtra', '');
});

after(async () => {
  await app.close();
  await db.close();
});

const get = async <T>(url: string): Promise<T> => (await app.inject({ method: 'GET', url, headers: { cookie } })).json<T>();

describe('filtering open leads by city', () => {
  it('counts the cities inside each state, leaving out leads with no city', async () => {
    const { cities } = await get<Facets>(`/api/sales/leads/facets?service=${SERVICE}`);
    assert.deepEqual(cities['Maharashtra'], { Nagpur: 3, Nashik: 2 });
    assert.deepEqual(cities['Karnataka'], { Mysuru: 1, Nagpur: 1 });
  });

  it('lists only the leads of the chosen city in the chosen state', async () => {
    const page = await get<Page>(`/api/sales/leads?service=${SERVICE}&state=Maharashtra&city=Nagpur`);
    assert.equal(page.total, 3);
    assert.deepEqual([...new Set(page.leads.map((l) => l.city))], ['Nagpur']);
  });
});
