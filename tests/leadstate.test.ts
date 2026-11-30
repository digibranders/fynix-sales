import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseLeadsCsv } from '../src/importer.js';
import { stateOf } from '../web-src/sales/util.js';

describe('the state of a lead', () => {
  it('uses the lead\'s own state, tidied to the standard spelling', () => {
    assert.equal(stateOf('Maharashtra', ''), 'Maharashtra');
    assert.equal(stateOf('  karnataka ', 'Anywhere, India'), 'Karnataka');
    assert.equal(stateOf('Texas', ''), 'Texas');
  });

  it('reads it from an Indian address when the lead has none', () => {
    assert.equal(stateOf('', 'Shop 1, Kothrud, Pune, Maharashtra 411038, India'), 'Maharashtra');
    assert.equal(stateOf('', '12 MG Road, Bengaluru, Karnataka 560001, India'), 'Karnataka');
    assert.equal(stateOf('', 'Connaught Place, New Delhi, Delhi 110001, India'), 'Delhi');
    assert.equal(stateOf('', 'Lane 4, Pune, Maharashtra, India'), 'Maharashtra');
  });

  it('leaves it empty when the address does not clearly name a state', () => {
    assert.equal(stateOf('', ''), '');
    assert.equal(stateOf('', 'Pune'), '');
    assert.equal(stateOf('', 'Kothrud, Pune, India'), '', 'a city is not a state');
    assert.equal(stateOf('', '5th Avenue, New York, NY 10001, USA'), '');
    assert.equal(stateOf('', 'Near the old mill, Pune, Maharashtra 411038'), '', 'no country, so it is not trusted');
  });
});

describe('the state of an imported lead', () => {
  it('is read from the State column, or from the Maps address when there is no such column', () => {
    const complete = JSON.stringify({ borough: 'Kothrud', city: 'Pune', state: 'Maharashtra', country: 'India' }).replace(/"/g, '""');
    const csv = ['title,place_id,address,complete_address', `Shop A,a1,"Kothrud, Pune","${complete}"`, 'Shop B,b1,Somewhere,'].join('\n');
    const parsed = parseLeadsCsv(csv);
    assert.equal(parsed.leads.find((l) => l.name === 'Shop A')?.state, 'Maharashtra');
    assert.equal(parsed.leads.find((l) => l.name === 'Shop B')?.state, '');
    const withColumn = parseLeadsCsv(['title,place_id,State', 'Shop C,c1,Gujarat'].join('\n'));
    assert.equal(withColumn.leads[0]?.state, 'Gujarat');
  });
});
