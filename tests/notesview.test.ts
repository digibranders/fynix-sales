import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { recentActivity, stagesToShow } from '../web-src/sales/notesview.js';

const note = (stage: string, by = 'u1') => ({ stage, by });

describe('which stages are listed with their notes', () => {
  it('keeps a stage that has a note after the lead is moved back', () => {
    assert.deepEqual(stagesToShow(['Follow Up', 'Didnt Pick', 'New'], [note('Meeting')]), ['Follow Up', 'Didnt Pick', 'New', 'Meeting']);
  });

  it('keeps notes written under an off-ramp the lead has since left', () => {
    assert.deepEqual(stagesToShow(['New'], [note('Invalid Number'), note('Invalid Number'), note('Lost')]), ['New', 'Invalid Number', 'Lost']);
  });

  it('adds nothing for system lines or stages already listed', () => {
    assert.deepEqual(stagesToShow(['New'], [note('Won', 'sys'), note('New')]), ['New']);
  });
});

describe('the short activity list on a phone', () => {
  const item = (stage: string, notes: number) => ({ stage, notes: Array.from({ length: notes }) });

  it('shows the newest moves, plus any older one that has a note', () => {
    const items = [item('a', 0), item('b', 0), item('c', 0), item('d', 1), item('e', 0), item('f', 2)];
    assert.deepEqual(recentActivity(items, 2).map((i) => i.stage), ['a', 'b', 'd', 'f']);
  });

  it('shows everything when the list is short', () => {
    assert.equal(recentActivity([item('a', 0)], 5).length, 1);
  });
});
