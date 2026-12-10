/** Splits a list into pages. Pure, so it can be tested without a page. */
export interface Page<T> {
  items: T[];
  /** 1-based, always inside the list. */
  page: number;
  pages: number;
  /** Position of the first and last item shown, counted from 1; 0 when the list is empty. */
  from: number;
  to: number;
}

export function pageOf<T>(all: readonly T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(all.length / size));
  const current = Math.min(pages, Math.max(1, page));
  const start = (current - 1) * size;
  const items = all.slice(start, start + size);
  return { items, page: current, pages, from: items.length ? start + 1 : 0, to: start + items.length };
}
