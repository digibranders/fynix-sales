import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageOf } from '../web-src/manager/paging.js';

const items = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('a page of the manager popup', () => {
  it('shows 25 at a time and says where the page sits', () => {
    const first = pageOf(items(60), 1, 25);
    assert.deepEqual([first.items.length, first.page, first.pages, first.from, first.to], [25, 1, 3, 1, 25]);
    const last = pageOf(items(60), 3, 25);
    assert.deepEqual([last.items[0], last.items.length, last.from, last.to], [51, 10, 51, 60]);
  });

  it('keeps the page number inside the list', () => {
    assert.equal(pageOf(items(30), 9, 25).page, 2);
    assert.equal(pageOf(items(30), 0, 25).page, 1);
  });

  it('has one page when everything fits, or there is nothing', () => {
    assert.equal(pageOf(items(25), 1, 25).pages, 1);
    assert.deepEqual(pageOf([], 1, 25), { items: [], page: 1, pages: 1, from: 0, to: 0 });
  });
});
