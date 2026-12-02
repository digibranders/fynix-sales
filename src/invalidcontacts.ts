import { csvRow } from './csv.js';
import type { Db } from './db.js';
import { all, one, run } from './db.js';

interface LeadContactRow {
  phone: string;
  personal_number: string;
  emails: string;
  invalid_phone: string;
  invalid_personal: string;
  invalid_emails: string;
  phone_invalid_at: number | null;
  email_invalid_at: number | null;
}

async function claimsWith(db: Db, leadId: string, status: string): Promise<boolean> {
  return (await one(db, 'SELECT 1 AS x FROM claims WHERE lead_id = ? AND status = ? LIMIT 1', [leadId, status])) !== undefined;
}

/**
 * Keeps a lead's contact details in step with what salespeople have marked. While any claim on the lead is
 * Invalid Number, the phone numbers are moved aside (so nobody is offered them and the Has phone filter skips the
 * lead); once none is, they are put back. Invalid Email does the same for the email addresses. The moved-aside
 * values are what the admin's "Invalid numbers" download lists.
 */
export async function syncInvalidContacts(db: Db, leadId: string, byUserId: string, now: number): Promise<void> {
  const lead = await one<LeadContactRow>(
    db,
    'SELECT phone, personal_number, emails, invalid_phone, invalid_personal, invalid_emails, phone_invalid_at, email_invalid_at FROM leads WHERE id = ?',
    [leadId],
  );
  if (!lead) return;
  const phoneBad = await claimsWith(db, leadId, 'Invalid Number');
  if (phoneBad && lead.phone_invalid_at === null) {
    await run(
      db,
      "UPDATE leads SET invalid_phone = phone, invalid_personal = personal_number, phone = '', personal_number = '', phone_invalid_at = ?, phone_invalid_by = ? WHERE id = ?",
      [now, byUserId, leadId],
    );
  } else if (!phoneBad && lead.phone_invalid_at !== null) {
    await run(
      db,
      "UPDATE leads SET phone = invalid_phone, personal_number = invalid_personal, invalid_phone = '', invalid_personal = '', phone_invalid_at = NULL, phone_invalid_by = NULL WHERE id = ?",
      [leadId],
    );
  }
  const emailBad = await claimsWith(db, leadId, 'Invalid Email');
  if (emailBad && lead.email_invalid_at === null) {
    await run(
      db,
      "UPDATE leads SET invalid_emails = emails, emails = '[]', email_invalid_at = ?, email_invalid_by = ? WHERE id = ?",
      [now, byUserId, leadId],
    );
  } else if (!emailBad && lead.email_invalid_at !== null) {
    await run(
      db,
      "UPDATE leads SET emails = invalid_emails, invalid_emails = '[]', email_invalid_at = NULL, email_invalid_by = NULL WHERE id = ?",
      [leadId],
    );
  }
}

export type ListExportKind = 'invalid' | 'clean';

const HEADER = [
  'name', 'place_id', 'main_category', 'category', 'area', 'city', 'address', 'phone', 'website', 'emails', 'whatsapp',
  'company', 'job_title', 'personal_number', 'keywords', 'linkedin_url', 'country', 'state', 'social_links',
];

function joined(json: string): string {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').join(', ') : '';
  } catch {
    return '';
  }
}

interface ExportRow {
  external_id: string;
  name: string;
  google_category: string;
  main_category: string;
  area: string;
  city: string;
  address: string;
  phone: string;
  website: string;
  emails: string;
  whatsapp: string;
  company: string;
  job_title: string;
  personal_number: string;
  keywords: string;
  linkedin_url: string;
  country: string;
  state: string;
  social_links: string;
  invalid_phone: string;
  invalid_personal: string;
  invalid_emails: string;
  phone_invalid_at: number | null;
  email_invalid_at: number | null;
  phone_by: string | null;
  email_by: string | null;
}

/**
 * One list as a CSV. "invalid" is the leads salespeople marked Invalid Number or Invalid Email, with the original
 * numbers and addresses and who marked them. "clean" is every lead except those with an invalid number; an invalid
 * email is left blank. Both use the importer's own column names, so the file can be imported again.
 */
export async function listCsv(db: Db, listId: string, kind: ListExportKind): Promise<string> {
  const rows = await all<ExportRow>(
    db,
    `SELECT l.external_id, l.name, l.main_category, l.google_category, l.area, l.city, l.address, l.phone, l.website, l.emails, l.whatsapp, l.company,
            l.job_title, l.personal_number, l.keywords, l.linkedin_url, l.country, l.state, l.social_links,
            l.invalid_phone, l.invalid_personal, l.invalid_emails, l.phone_invalid_at, l.email_invalid_at,
            pu.name AS phone_by, eu.name AS email_by
       FROM leads l
       LEFT JOIN users pu ON pu.id = l.phone_invalid_by
       LEFT JOIN users eu ON eu.id = l.email_invalid_by
      WHERE l.list_id = ? AND ${kind === 'invalid' ? '(l.phone_invalid_at IS NOT NULL OR l.email_invalid_at IS NOT NULL)' : 'l.phone_invalid_at IS NULL'}
      ORDER BY lower(l.name), l.id`,
    [listId],
  );
  const lines = [csvRow(kind === 'invalid' ? [...HEADER, 'invalid', 'marked_by', 'marked_on'] : HEADER)];
  for (const r of rows) {
    const phoneBad = r.phone_invalid_at !== null;
    const emailBad = r.email_invalid_at !== null;
    const base = [
      r.name, r.external_id, r.main_category, r.google_category, r.area, r.city, r.address,
      kind === 'invalid' && phoneBad ? r.invalid_phone : r.phone,
      r.website,
      kind === 'invalid' && emailBad ? joined(r.invalid_emails) : joined(r.emails),
      r.whatsapp, r.company, r.job_title,
      kind === 'invalid' && phoneBad ? r.invalid_personal : r.personal_number,
      r.keywords, r.linkedin_url, r.country, r.state, joined(r.social_links),
    ];
    if (kind === 'clean') {
      lines.push(csvRow(base));
      continue;
    }
    const what = phoneBad && emailBad ? 'Phone and email' : phoneBad ? 'Phone' : 'Email';
    const at = Math.max(r.phone_invalid_at ?? 0, r.email_invalid_at ?? 0);
    const by = phoneBad ? r.phone_by : r.email_by;
    lines.push(csvRow([...base, what, by ?? '', new Date(at).toISOString().slice(0, 10)]));
  }
  return lines.join('\n') + '\n';
}
