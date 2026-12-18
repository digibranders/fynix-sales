import { inflateRawSync } from 'node:zlib';

/** A small reader for the zip format, used for .xlsx workbooks and for .zip files of lead lists. */

export const MAX_PART = 60 * 1024 * 1024;

/** How a file is named in error messages: "an .xlsx file" and "The .xlsx file". */
export interface ZipLabel {
  a: string;
  the: string;
}
export type ZipMap = Map<string, ZipEntry>;

export interface ZipEntry {
  method: number;
  compressedSize: number;
  localOffset: number;
}

export function readZip(buf: Buffer, label: ZipLabel): ZipMap {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`That does not look like ${label.a}.`);
  const count = buf.readUInt16LE(eocd + 10);
  if (count === 0xffff) throw new Error(`${label.the} is too large to read.`);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error(`${label.the} is damaged.`);
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    out.set(buf.toString('utf8', p + 46, p + 46 + nameLen), { method, compressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export function zipPart(buf: Buffer, zip: ZipMap, name: string, label: ZipLabel): string | null {
  const e = zip.get(name);
  if (!e) return null;
  const p = e.localOffset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50) throw new Error(`${label.the} is damaged.`);
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const raw = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return raw.toString('utf8');
  if (e.method !== 8) throw new Error(`${label.the} uses a compression this importer cannot read.`);
  try {
    return inflateRawSync(raw, { maxOutputLength: MAX_PART }).toString('utf8');
  } catch {
    throw new Error(`${label.the} is damaged or too large.`);
  }
}

const ZIP: ZipLabel = { a: 'a .zip file', the: 'The .zip file' };
const MAX_FILES = 500;
const MAX_TOTAL = 250 * 1024 * 1024;

/**
 * The CSV files inside a .zip, in name order. Folders, macOS leftovers (__MACOSX, ._name), summary files
 * (a name starting with an underscore, such as _summary.csv) and anything that is not a .csv are left out.
 */
export function zipCsvFiles(buf: Buffer): { name: string; text: string }[] {
  const zip = readZip(buf, ZIP);
  const names = [...zip.keys()]
    .filter((name) => {
      const base = name.slice(name.lastIndexOf('/') + 1);
      return !name.endsWith('/') && !name.startsWith('__MACOSX/') && !base.startsWith('.') && !base.startsWith('_') && /\.csv$/i.test(base);
    })
    .sort();
  if (names.length === 0) throw new Error('The .zip file has no .csv files in it.');
  if (names.length > MAX_FILES) throw new Error(`The .zip file has ${names.length} CSV files. The limit is ${MAX_FILES}.`);
  let total = 0;
  return names.map((name) => {
    const text = zipPart(buf, zip, name, ZIP) ?? '';
    total += text.length;
    if (total > MAX_TOTAL) throw new Error('The .zip file is too large once opened.');
    return { name, text };
  });
}
