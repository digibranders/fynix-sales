import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { all, fillCities, one, openDb, run } from '../src/db.js';
import { seedDatabase } from '../src/seed.js';
import { cityOf } from '../src/states.js';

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

describe('working out a lead’s city', () => {
  it('keeps the city the file gave', () => {
    assert.equal(cityOf('Nagpur', 'Gandhibagh, Nagpur, Maharashtra 440018'), 'Nagpur');
  });

  it('reads it from the address, just before the state, when the file has none or says Other', () => {
    assert.equal(cityOf('', 'Samru Baugh Rd, Bhiwandi, Maharashtra 421308'), 'Bhiwandi');
    assert.equal(cityOf('Other', 'Kandivali West, Mumbai, Maharashtra 400067, India'), 'Mumbai');
    assert.equal(cityOf('other', 'Old Jalna, Jalna, Maharashtra'), 'Jalna');
    /* a city territory is its own city, whatever locality comes before it */
    assert.equal(cityOf('', 'Ajmal Khan Rd, Karol Bagh, Delhi 110005'), 'Delhi');
    assert.equal(cityOf('', 'Connaught Place, New Delhi, Delhi 110001'), 'New Delhi');
  });

  it('leaves it empty when the address does not say', () => {
    assert.equal(cityOf('', 'Kothrud, Pune'), '');
    assert.equal(cityOf('', 'Maharashtra 440018'), '');
    /* a street or building before the state is not a city */
    assert.equal(cityOf('', 'Sonam Society, Shop no 7 Opposite LIC Office, Maharashtra'), '');
    assert.equal(cityOf('Other', ''), '');
  });
});

describe('leads imported before the city was worked out', () => {
  it('gets its city filled in, once', async () => {
    const id = (await one<{ id: string }>(db, "SELECT id FROM leads WHERE name LIKE 'Sample %' ORDER BY name DESC LIMIT 1"))?.id;
    assert.ok(id);
    await run(db, "UPDATE leads SET city = '', address = 'Parnaka, Kaneri, Bhiwandi, Maharashtra 421308' WHERE id = ?", [id]);
    assert.ok((await fillCities(db)) >= 1);
    assert.equal((await one<{ city: string }>(db, 'SELECT city FROM leads WHERE id = ?', [id]))?.city, 'Bhiwandi');
    assert.equal(await fillCities(db), 0);
  });
});
