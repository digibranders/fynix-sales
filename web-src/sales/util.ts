/** Pure helpers: escaping, wording and dates. None of these touch the page or its state. */

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(s: string | number): string {
  return String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

export function toTitleCase(s: string | null | undefined): string {
  if (!s) return '';
  return String(s)
    .toLowerCase()
    .replace(/(^|[^a-zA-Z0-9'])([a-z])/g, (_m, p1: string, p2: string) => p1 + p2.toUpperCase());
}

export function plural(n: number): string {
  return n + (n === 1 ? ' lead' : ' leads');
}

export function sclass(s: string): string {
  return 'st-' + (s.split(' ')[0] ?? '').toLowerCase();
}
/** Stage names as they show on screen. */
export function SL(s: string): string {
  return s === 'Didnt Pick' ? "Didn't Pick" : s === 'Won' ? 'Paid' : s;
}
export function sysText(t: string): string {
  return String(t).replace(/\bDidnt Pick\b/g, "Didn't Pick").replace(/\bWon\b/g, 'Paid');
}

export function safeUrl(u: string): string {
  return /^https?:\/\//i.test(u) ? u : '';
}
export function domain(u: string): string {
  return u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/.*$/, '');
}
export function catLabel(c: string): string {
  return c.replace(/Jewelry/g, 'Jewellery').replace(/jewelry/g, 'jewellery').replace(/Jeweler/g, 'Jeweller').replace(/jeweler/g, 'jeweller');
}
export function ucfirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function socialLabel(u: string): string {
  const t = u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '');
  return t.length > 30 ? t.slice(0, 29) + '…' : t;
}
/** A WhatsApp link from the WhatsApp number or, failing that, the phone number ('' when there is neither). */
export function waLinkOf(wa: string, phone: string): string {
  let d = wa || (phone ? phone.replace(/\D/g, '') : '');
  if (d.length === 10) d = '91' + d;
  return d ? 'https://wa.me/' + d : '';
}

/* ---------- dates ---------- */

export function fmtAt(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
export function pad2(n: number): string {
  return n < 10 ? '0' + n : '' + n;
}
export function dkey(d: Date): string {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
export function dayOffset(n: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return dkey(d);
}
export function diffDays(key: string): number {
  const a = new Date(key + 'T12:00:00');
  const b = new Date();
  b.setHours(12, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 864e5);
}
export function fuFull(key: string): string {
  const d = new Date(key + 'T12:00:00');
  return d.getDate() + ' ' + d.toLocaleDateString('en-GB', { month: 'short' }) + ' (' + d.toLocaleDateString('en-GB', { weekday: 'short' }) + ')';
}
export function fuText(key: string): string {
  const d = diffDays(key);
  if (d < 0) return -d + (d === -1 ? ' day late' : ' days late');
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  return fuFull(key);
}
export function agoText(ts: number): string {
  const m = Math.round((Date.now() - ts) / 6e4);
  if (m < 2) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : d + ' days ago';
}
export function monthKey(y: number, m: number): string {
  return y + '-' + String(m + 1).padStart(2, '0');
}
export function shiftM(key: string, d: number): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7)) - 1 + d;
  const dt = new Date(y, m, 1);
  return monthKey(dt.getFullYear(), dt.getMonth());
}

/** Whether the object has its own property with this name. */
export function has(o: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

/** Indian states and union territories, as Google writes them in an address. */
const INDIAN_STATES: readonly string[] = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir',
  'Ladakh', 'Lakshadweep', 'Puducherry',
];
const STATE_BY_LOWER: Record<string, string> = Object.fromEntries(INDIAN_STATES.map((n) => [n.toLowerCase(), n]));

/** Well-known cities, for leads whose address does not spell out the state. */
const STATE_OF_CITY: Record<string, string> = {
  mumbai: 'Maharashtra', 'navi mumbai': 'Maharashtra', thane: 'Maharashtra', pune: 'Maharashtra', nagpur: 'Maharashtra', nashik: 'Maharashtra', aurangabad: 'Maharashtra',
  'kalyan': 'Maharashtra', 'vasai': 'Maharashtra', 'virar': 'Maharashtra', 'pimpri-chinchwad': 'Maharashtra', 'pimpri chinchwad': 'Maharashtra', kolhapur: 'Maharashtra',
  'new delhi': 'Delhi', delhi: 'Delhi', gurgaon: 'Haryana', gurugram: 'Haryana', faridabad: 'Haryana', noida: 'Uttar Pradesh', ghaziabad: 'Uttar Pradesh', lucknow: 'Uttar Pradesh',
  kanpur: 'Uttar Pradesh', agra: 'Uttar Pradesh', varanasi: 'Uttar Pradesh', bengaluru: 'Karnataka', bangalore: 'Karnataka', mysuru: 'Karnataka', mysore: 'Karnataka',
  hyderabad: 'Telangana', chennai: 'Tamil Nadu', coimbatore: 'Tamil Nadu', madurai: 'Tamil Nadu', kochi: 'Kerala', thiruvananthapuram: 'Kerala', kolkata: 'West Bengal',
  ahmedabad: 'Gujarat', surat: 'Gujarat', vadodara: 'Gujarat', rajkot: 'Gujarat', jaipur: 'Rajasthan', jodhpur: 'Rajasthan', udaipur: 'Rajasthan', indore: 'Madhya Pradesh',
  bhopal: 'Madhya Pradesh', patna: 'Bihar', bhubaneswar: 'Odisha', visakhapatnam: 'Andhra Pradesh', vijayawada: 'Andhra Pradesh', chandigarh: 'Chandigarh', ludhiana: 'Punjab',
  amritsar: 'Punjab', dehradun: 'Uttarakhand', ranchi: 'Jharkhand', guwahati: 'Assam', panaji: 'Goa',
};

function lookup(part: string): string {
  const key = part.replace(/\s*\d{5,6}\s*$/, '').trim().toLowerCase();
  return STATE_BY_LOWER[key] ?? '';
}

/**
 * The state a lead is in. It comes from the lead's own State when there is one; otherwise from a state named in the
 * address ("..., Pune, Maharashtra 411038, India", with or without the country), then from a well-known city in the
 * address or the city field. Empty when unknown.
 */
export function stateOf(state: string, address: string, city = ''): string {
  const own = (state || '').trim();
  if (own) return STATE_BY_LOWER[own.toLowerCase()] ?? own;
  const parts = (address || '').split(',').map((p) => p.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const hit = lookup(parts[i]);
    if (hit) return hit;
  }
  const cities = [...parts.slice().reverse(), (city || '').trim()];
  for (const c of cities) {
    const hit = STATE_OF_CITY[c.replace(/\s*\d{5,6}\s*$/, '').trim().toLowerCase()];
    if (hit) return hit;
  }
  return '';
}
