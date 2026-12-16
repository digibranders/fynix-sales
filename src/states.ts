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

/** Words that mark part of an address as a building or a street, not a city. */
const NOT_A_CITY = /\d|\b(shop|opp|opposite|near|behind|road|rd|floor|society|building|lane|marg|street)\b/i;

/**
 * The city a lead is in: the one its file gave, or, when that is blank or "Other", the part of the address just
 * before the state ("..., Bhiwandi, Maharashtra 421308"). Empty when the address does not say.
 */
export function cityOf(city: string, address: string): string {
  const own = (city || '').trim();
  if (own && own.toLowerCase() !== 'other') return own;
  const parts = (address || '').split(',').map((p) => p.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const state = lookup(parts[i] ?? '');
    if (!state) continue;
    const before = parts[i - 1] ?? '';
    if (state === 'Delhi' || state === 'Chandigarh') return before === 'New Delhi' ? before : state;
    return before.length <= 30 && !NOT_A_CITY.test(before) ? before : '';
  }
  return '';
}
