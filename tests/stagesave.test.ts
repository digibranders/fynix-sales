import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStageSaver, restoreStage, withStage } from '../web-src/sales/stagesave.js';
import type { Claim } from '../web-src/sales/types.js';

const claim = (over: Partial<Claim> = {}): Claim => ({
  id: 'c1', owner: 'u1', status: 'New', next: '', last: 1, history: [{ s: 'New', t: 1 }], comments: [], verified: 0, verifiedAt: null, verifiedBy: null, verificationNote: null, ...over,
});

/** A request that is answered only when the test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('showing a stage before the server has answered', () => {
  it('moves the claim to the new stage and records the move', () => {
    const shown = withStage(claim(), 'Contacted', '', 50);
    assert.equal(shown.status, 'Contacted');
    assert.equal(shown.last, 50);
    assert.deepEqual(shown.history.map((h) => h.s), ['New', 'Contacted']);
  });

  it('keeps a follow-up date only in Follow Up', () => {
    assert.equal(withStage(claim(), 'Follow Up', '2026-12-11', 50).next, '2026-12-11');
    const left = withStage(claim({ status: 'Follow Up', next: '2026-12-11' }), 'Meeting', '', 50);
    assert.equal(left.next, '');
  });

  it('drops an earlier manager verification', () => {
    const shown = withStage(claim({ status: 'Won', verified: 1, verifiedBy: 'm', verifiedAt: 2, verificationNote: 'ok' }), 'Lost', '', 50);
    assert.deepEqual([shown.verified, shown.verifiedAt, shown.verifiedBy, shown.verificationNote], [0, null, null, null]);
  });

  it('puts the stage back on failure without losing a note added meanwhile', () => {
    const before = claim();
    const current = { ...withStage(before, 'Contacted', '', 50), comments: [{ id: 1, by: 'u1', stage: 'New', text: 'hi', at: 60, edited: false }] };
    const back = restoreStage(current, before);
    assert.equal(back.status, 'New');
    assert.deepEqual(back.history, before.history);
    assert.equal(back.comments.length, 1);
  });
});

describe('saving a stage', () => {
  it('shows at once, then keeps what the server sent', async () => {
    const saver = createStageSaver();
    const request = deferred<string>();
    const seen: string[] = [];
    const started = saver.save('c1', {
      show: () => seen.push(`show ${saver.isSaving('c1')}`),
      send: () => request.promise,
      keep: (saved) => seen.push(`keep ${saved} ${saver.isSaving('c1')}`),
      undo: () => seen.push('undo'),
    });
    assert.equal(started, true);
    assert.deepEqual(seen, ['show true']);
    request.resolve('saved');
    await settle();
    assert.deepEqual(seen, ['show true', 'keep saved false']);
  });

  it('undoes the change when the save fails', async () => {
    const saver = createStageSaver();
    const request = deferred<string>();
    const errors: unknown[] = [];
    let saving = true;
    saver.save('c1', {
      show: () => {},
      send: () => request.promise,
      keep: () => assert.fail('nothing was saved'),
      undo: (error) => {
        errors.push(error);
        saving = saver.isSaving('c1');
      },
    });
    const failure = new Error('offline');
    request.reject(failure);
    await settle();
    assert.deepEqual(errors, [failure]);
    assert.equal(saving, false);
  });

  it('refuses a second change to the same lead until the first is answered, but not to another lead', async () => {
    const saver = createStageSaver();
    const first = deferred<string>();
    const sent: string[] = [];
    const steps = (name: string, answer: Promise<string>) => ({
      show: () => {},
      send: () => {
        sent.push(name);
        return answer;
      },
      keep: () => {},
      undo: () => {},
    });
    assert.equal(saver.save('c1', steps('first', first.promise)), true);
    assert.equal(saver.save('c1', steps('second', first.promise)), false);
    assert.equal(saver.save('c2', steps('other', first.promise)), true);
    assert.deepEqual(sent, ['first', 'other']);
    first.resolve('ok');
    await settle();
    assert.equal(saver.save('c1', steps('third', first.promise)), true);
  });
});
