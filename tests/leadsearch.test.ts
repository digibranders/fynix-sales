import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stageTabs } from '../web-src/sales/stagetabs.js';
import { matchesPhone } from '../web-src/sales/util.js';

describe('searching Assigned by mobile number', () => {
  const numbers = ['+91 98334 56789', ''];

  it('finds a number however it is spaced', () => {
    for (const query of ['98334', '9833456789', '98334 56789', '+91 98334', '98334-567']) {
      assert.equal(matchesPhone(query, numbers), true, query);
    }
  });

  it('looks in every number the lead has', () => {
    assert.equal(matchesPhone('99001', ['', '+91 99001 23456']), true);
  });

  it('does not treat a name, or a couple of digits, as a number', () => {
    assert.equal(matchesPhone('studio 98334', numbers), false);
    assert.equal(matchesPhone('98', numbers), false);
    assert.equal(matchesPhone('', numbers), false);
    assert.equal(matchesPhone('11111', numbers), false);
  });
});

describe('the chosen stage tab while searching', () => {
  const order = ['New', 'Follow Up', 'Won'];

  it('stays on screen when nothing in it matches', () => {
    assert.deepEqual(stageTabs(['Won'], order, 'New'), [
      { stage: 'New', count: 0 },
      { stage: 'Won', count: 1 },
    ]);
  });
});
