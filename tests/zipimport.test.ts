import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';
import { openDb } from '../src/db.js';
import { parseLeadsZip } from '../src/importer.js';
import { seedDatabase } from '../src/seed.js';
import { makeZip } from './helpers/zipfile.js';

const PASSWORD = 'test-password-123';
const HEADER = 'state,city,title,main_category,phone,address,place_id';
const MAHARASHTRA = [HEADER, 'Maharashtra,Pune,Pune Books,Books,9820011111,"Camp, Pune, Maharashtra",z1', 'Maharashtra,Mumbai,Mumbai Books,Books,9820022222,"Dadar, Mumbai, Maharashtra",z2'].join('\n');
const GOA = [HEADER, 'Goa,Panaji,Goa Books,Books,9820033333,"Panaji, Goa",z3', 'Goa,Panaji,Pune Books again,Books,9820044444,"Panaji, Goa",z1'].join('\n');
const zip = makeZip([
  { name: 'books/maharashtra.csv', text: MAHARASHTRA },
  { name: 'books/goa.csv', text: GOA, stored: true },
  { name: 'books/_summary.csv', text: 'state,leads\nMaharashtra,2\nGoa,2' },
  { name: '__MACOSX/books/._goa.csv', text: 'junk' },
  { name: 'books/notes.txt', text: 'not a csv' },
]);

let app: FastifyInstance;
let db: Db;

before(async () => {
  db = await openDb(':memory:');
  await seedDatabase(db, PASSWORD, {});
  app = await buildApp(db, { ...loadConfig(), databaseUrl: ':memory:', production: false });
});

after(async () => {
  await app.close();
  await db.close();
});

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } });
  const cookie = res.cookies.find((c) => c.name === 'ld_session');
  assert.ok(cookie);
  return `ld_session=${cookie.value}`;
}

describe('reading a zip of lead files', () => {
  it('reads every CSV in it as one list, and leaves out summaries, macOS leftovers and other files', () => {
    const parsed = parseLeadsZip(zip);
    assert.equal(parsed.files, 2);
    assert.deepEqual(parsed.leads.map((l) => l.name).sort(), ['Goa Books', 'Mumbai Books', 'Pune Books', 'Pune Books again']);
  });

  it('says so when it is not a zip, has no CSV, or one file cannot be read', () => {
    assert.throws(() => parseLeadsZip(Buffer.from('a,b\n1,2')), /zip/i);
    assert.throws(() => parseLeadsZip(makeZip([{ name: 'readme.txt', text: 'hi' }])), /no \.csv files/);
    assert.throws(() => parseLeadsZip(makeZip([{ name: 'good.csv', text: MAHARASHTRA }, { name: 'bad.csv', text: 'foo,bar\n1,2' }])), /bad\.csv/);
  });
});

describe('importing a zip as the superadmin', () => {
  it('adds the leads of every file to one list, skips repeats, and shows them to the right salespeople', async () => {
    const aarav = await login('aarav@fynix.test');
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/lists',
      headers: { cookie: aarav },
      payload: { name: 'Books all India', category: 'reach', fileName: 'books.zip', zip: zip.toString('base64'), workspaceIds: ['reach-social-media'] },
    });
    assert.equal(res.statusCode, 201, res.body);
    const body = JSON.parse(res.body) as { added: number; duplicates: number; files: number };
    assert.equal(body.added, 3, 'z1 appears in both files and counts once');
    assert.equal(body.duplicates, 1);
    assert.equal(body.files, 2);

    const open = async (email: string): Promise<{ leads: { name: string; state: string; city: string }[] }> => {
      const cookie = await login(email);
      const res = await app.inject({ method: 'GET', url: '/api/sales/leads?service=reach-social-media', headers: { cookie } });
      assert.equal(res.statusCode, 200, res.body);
      return res.json();
    };
    const aisha = await open('aisha@fynix.test');
    // Files are read in name order, so the Goa row for z1 is the one kept.
    assert.deepEqual(aisha.leads.map((l) => l.name).filter((n) => n.includes('Books')).sort(), ['Goa Books', 'Mumbai Books', 'Pune Books again']);
    assert.equal(aisha.leads.find((l) => l.name === 'Goa Books')?.state, 'Goa');
    assert.equal(aisha.leads.find((l) => l.name === 'Mumbai Books')?.city, 'Mumbai');
    const rohan = await app.inject({ method: 'GET', url: '/api/sales/leads?service=reach-social-media', headers: { cookie: await login('rohan@fynix.test') } });
    assert.notEqual(rohan.statusCode, 200, 'a Scale salesperson cannot open a Reach service');
  });

  it('refuses a zip that is not a zip, and one with nothing to import', async () => {
    const aarav = await login('aarav@fynix.test');
    const post = (zipText: string) =>
      app.inject({ method: 'POST', url: '/api/admin/lists', headers: { cookie: aarav }, payload: { name: 'Bad zip', category: 'reach', zip: zipText, workspaceIds: ['reach-social-media'] } });
    assert.equal((await post(Buffer.from('not a zip').toString('base64'))).statusCode, 400);
    assert.equal((await post(makeZip([{ name: 'a.txt', text: 'x' }]).toString('base64'))).statusCode, 400);
    const again = await post(zip.toString('base64'));
    assert.equal(again.statusCode, 400, 'every lead in it is already in a list');
  });
});
