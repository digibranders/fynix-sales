import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inTab, newestFirst, stageTabs } from '../web-src/sales/stagetabs.js';

const ORDER = ['New', 'Follow Up', 'Won', 'Lost'];

describe('the stage tabs on Assigned', () => {
  it('counts each stage that has leads, in pipeline order', () => {
    assert.deepEqual(stageTabs(['Lost', 'New', 'New', 'Won'], ORDER), [
      { stage: 'New', count: 2 },
      { stage: 'Won', count: 1 },
      { stage: 'Lost', count: 1 },
    ]);
  });

  it('shows only the chosen stage, or everything', () => {
    assert.equal(inTab({ id: 'a', status: 'New' }, 'New', null), true);
    assert.equal(inTab({ id: 'a', status: 'Lost' }, 'New', null), false);
    assert.equal(inTab({ id: 'a', status: 'Lost' }, '', null), true);
  });

  it('keeps the lead that is open in view after its stage changes', () => {
    assert.equal(inTab({ id: 'a', status: 'Follow Up' }, 'New', 'a'), true);
    assert.equal(inTab({ id: 'b', status: 'Follow Up' }, 'New', 'a'), false);
  });
});

describe('the order of New leads', () => {
  const lead = (name: string, ...times: number[]) => ({ name, history: times.map((t) => ({ t })) });

  it('puts the most recently assigned first, then by name', () => {
    const list = [lead('Old', 100), lead('Zed', 300), lead('Amy', 300), lead('Mid', 200)];
    assert.deepEqual(list.sort(newestFirst).map((l) => l.name), ['Amy', 'Zed', 'Mid', 'Old']);
  });

  it('goes by when the lead was assigned, not by later moves', () => {
    assert.deepEqual([lead('Worked', 100, 900), lead('Fresh', 500)].sort(newestFirst).map((l) => l.name), ['Fresh', 'Worked']);
  });
});
