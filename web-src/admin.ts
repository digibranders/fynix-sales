import { api, messageOf } from './admin/api.js';
import type {
  Audience,
  Bootstrap,
  Category,
  CategoryFilter,
  CouponCreateBody,
  CouponForm,
  DrawerForm,
  FormCat,
  InviteResult,
  LeadList,
  LeadsPage,
  MainCategories, LeadOwners, LeadsState,
  LinkInfo,
  ListCreateBody,
  ListImportResult,
  Metric,
  ModalForm,
  ModalKind,
  PageState,
  Person,
  PickItem,
  Role,
  TargetsBody,
  UserCreateBody,
  UserCreateResult,
  View,
  Workspace,
  WorkspaceCreateBody,
} from './admin/types.js';
import { takeEmbedded } from './shared/boot.js';
import { RUPEE, clientCards } from './shared/coupons.js';
import { el } from './shared/dom.js';
import { initPwa } from './shared/pwa.js';

initPwa();

const NAVICON: Record<string, string> = {

  overview:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="8" rx="1.5"/><rect x="13" y="4" width="7" height="5" rx="1.5"/><rect x="13" y="12" width="7" height="8" rx="1.5"/><rect x="4" y="15" width="7" height="5" rx="1.5"/></svg>',
  workspaces:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><path d="M16.8 13.5v6.5M13.5 16.8H20"/></svg>',
  lists:'<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.8" cy="6" r="1"/><circle cx="4.8" cy="12" r="1"/><circle cx="4.8" cy="18" r="1"/></svg>',
  leads:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M5 20c.6-3.6 3.5-5.5 7-5.5s6.4 1.9 7 5.5"/></svg>',
  notify:'<svg viewBox="0 0 24 24"><path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/></svg>',
  reports:'<svg viewBox="0 0 24 24"><path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8.5h5M9.5 17v-3M12.5 17v-5.5M15.5 17v-2"/></svg>',
  team:'<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.5-3.2 2.8-4.8 5.5-4.8s5 1.6 5.5 4.8"/><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.5 14.5c1.7.6 2.7 2 3 4.5"/></svg>'
};
const CATS: readonly Category[] = ['scale', 'reach'];
const PLUS = '<svg viewBox="0 0 14 14"><path d="M7 2v10M2 7h10"/></svg>';
const STAGE_LIST: readonly string[] = ['New', "Didn't Pick", 'Follow Up', 'Meeting', 'Paid', 'Lost', 'Invalid Number', 'Invalid Email'];
const MONTHS: readonly string[] = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

let D: Bootstrap | null = null; /* bootstrap data from the server */
const NOW = new Date();
const S: PageState = {
  report: { y: NOW.getFullYear(), m: NOW.getMonth() },
  view: 'overview',
  cat: 'all',
  modal: null,
  form: { m: null, drawer: null },
  leads: { q: '', page: 1, res: null, loading: false, has: [], main: '', mains: null, owner: '', owners: null, dd: '' },
  drawerId: null,
  listConfirm: null,
  userConfirm: null,
  notify: { audience: 'both', subject: '', body: '', busy: false, error: '', confirm: null },
};

/** The bootstrap data. Nothing is drawn before it has loaded, so a missing value is a bug. */
function data(): Bootstrap {
  if (!D) throw new Error('The page data has not loaded yet.');
  return D;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

let toastTimer: number | undefined;
function toast(m: string): void {
  const e = el('toast');
  e.textContent = m;
  e.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    e.hidden = true;
  }, 3200);
}
function fail(e: unknown): void {
  toast(messageOf(e));
}

/* ---------- narrowing ---------- */
function isCategory(v: string | undefined): v is Category {
  return v === 'scale' || v === 'reach';
}
function isCategoryFilter(v: string | undefined): v is CategoryFilter {
  return v === 'all' || isCategory(v);
}
const ROLE_NAME: Record<Role, string> = { sales: 'Sales', manager: 'Manager', superadmin: 'Superadmin' };
function isFormCat(v: string | undefined): v is FormCat {
  return v === 'both' || isCategory(v);
}
function isRole(v: string | undefined): v is Role {
  return v === 'sales' || v === 'manager' || v === 'superadmin';
}
function isView(v: string | undefined): v is View {
  return v !== undefined && Object.prototype.hasOwnProperty.call(VIEWS, v);
}

/* ---------- lookups ---------- */
function ws(id: string): Workspace | undefined {
  return data().workspaces.find((w) => w.id === id);
}
function person(id: string): Person | undefined {
  return data().people.find((p) => p.id === id);
}
function list(id: string): LeadList | undefined {
  return data().lists.find((l) => l.id === id);
}
function catName(c: Category): string {
  return data().categories[c].name;
}
function inCat(x: { category: Category | null }): boolean {
  return S.cat === 'all' || x.category === S.cat;
}
function pInCat(p: Person): boolean {
  return S.cat === 'all' || p.role === 'superadmin' || (p.role === 'manager' && p.category === null) || p.category === S.cat;
}
function ct(c: Category | null): string {
  return c ? '<span class="ct"><i class="mk ' + c + '"></i>' + esc(catName(c)) + '</span>' : '<span class="ct muted">Both</span>';
}
function chip(w: Workspace): string {
  return '<span class="chip">' + esc(w.name) + (S.cat === 'all' ? ' <span class="muted">· ' + esc(catName(w.category)) + '</span>' : '') + '</span>';
}
function av(p: Person): string {
  return '<span class="av">' + esc(p.ini) + '</span>';
}
function num(n: number): string {
  return '<span class="num">' + Number(n).toLocaleString('en-IN') + '</span>';
}
function when(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const day = 864e5;
  const diff = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / day);
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (diff <= 0) return 'Today, ' + t;
  if (diff === 1) return 'Yesterday, ' + t;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function wsOf(p: Person): string {
  if (p.role === 'manager') return '<span class="muted">Team and leads, view only</span>';
  return p.role === 'superadmin'
    ? '<span class="muted">Every workspace</span>'
    : p.workspaceIds.length
      ? '<div class="chips">' +
        p.workspaceIds
          .map((i) => {
            const w = ws(i);
            return w ? chip(w) : '';
          })
          .join('') +
        '</div>'
      : '<span class="muted">None yet</span>';
}

/* ---------- chrome ---------- */
function nav(): void {
  const d = data();
  const names: Record<string, string> = { overview: 'Overview', workspaces: 'Services', lists: 'Data', leads: 'All leads', team: 'Team', reports: 'Reports', notify: 'Notifications' };
  const cnt: Record<string, number | undefined> = {
    workspaces: d.workspaces.filter(inCat).length,
    lists: d.lists.filter(inCat).length,
    team: d.people.filter(pInCat).length,
  };
  document.querySelectorAll<HTMLElement>('.nv').forEach((b) => {
    const v = b.dataset['view'] ?? '';
    const count = cnt[v];
    b.innerHTML = NAVICON[v] + '<span>' + names[v] + '</span>' + (count != null ? '<span class="c">' + count + '</span>' : '');
    if (v === S.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const filters: CategoryFilter[] = ['all', 'scale', 'reach'];
  el('cats').innerHTML = filters
    .map((c) => '<button type="button" data-cat="' + c + '" aria-pressed="' + (S.cat === c) + '">' + (c === 'all' ? '' : '<i class="mk ' + c + '"></i>') + (c === 'all' ? 'All' : esc(catName(c))) + '</button>')
    .join('');
  el('catnote').textContent = S.cat === 'all' ? 'Showing Scale and Reach together.' : catName(S.cat) + ': ' + d.categories[S.cat].sub.toLowerCase() + '. Its own lists, leads and people.';
  el('view').setAttribute('data-tone', S.cat);
  el('me-av').textContent = d.me.ini;
  el('me-name').textContent = d.me.name;
}
function sub(): string {
  return S.cat === 'all' ? 'Scale and Reach' : catName(S.cat) + ', ' + data().categories[S.cat].sub.toLowerCase();
}
function head(t: string, s: string, actions?: string): string {
  return '<div class="head"><h1>' + t + '</h1><span class="sub">' + s + '</span><div class="r">' + (actions || '') + '</div></div>';
}

/* ---------- views ---------- */
function vOverview(): string {
  const d = data();
  const W = d.workspaces.filter(inCat);
  const L = d.lists.filter(inCat);
  const P = d.people.filter((p) => p.role === 'sales' && pInCat(p));
  let total = 0;
  let claimed = 0;
  W.forEach((w) => {
    total += w.leadCount;
    claimed += w.claimedCount;
  });
  const leadsImported = L.reduce((a, l) => a + l.leadCount, 0);
  let h = head('Overview', sub());
  h +=
    '<div class="stats"><div class="stat"><b>' + leadsImported.toLocaleString('en-IN') + '</b><span>Leads imported</span></div>' +
    '<div class="stat"><b>' + claimed.toLocaleString('en-IN') + '</b><span>Claims across services</span></div>' +
    '<div class="stat"><b>' + (total ? Math.round((claimed / total) * 100) : 0) + '%</b><span>Claimed</span></div>' +
    '<div class="stat"><b>' + P.filter((p) => p.active && !p.invited).length + '</b><span>Active salespeople</span></div></div>';
  h +=
    '<div class="two"><div class="blk"><h2>Services</h2>' +
    (W.length
      ? W.map((w, i) => {
          const pct = w.leadCount ? Math.round((w.claimedCount / w.leadCount) * 100) : 0;
          return '<div class="wsrow"><span class="wsn"><span class="muted num" style="margin-right:8px">' + (i + 1) + '</span>' + esc(w.name) + (S.cat === 'all' ? ' ' + ct(w.category) : '') + '</span><span class="bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span><span class="muted num">' + w.claimedCount + ' / ' + w.leadCount + '</span><span class="num" style="text-align:right">' + pct + '%</span></div>';
        }).join('')
      : '<div class="muted">No workspaces yet.</div>') +
    '</div>' +
    '<div class="blk"><h2>Recent activity</h2>' +
    (() => {
      const a = d.activity.filter((x) => S.cat === 'all' || !x.category || x.category === S.cat).slice(0, 8);
      return a.length ? '<ul class="act">' + a.map((x) => '<li><span>' + esc(x.text) + '</span><small>' + (x.sub ? esc(x.sub) + ' · ' : '') + when(x.at) + '</small></li>').join('') + '</ul>' : '<div class="muted">Nothing yet.</div>';
    })() +
    '</div></div>';
  h +=
    '<div class="blk"><h2>Salespeople this month</h2>' +
    (P.length
      ? '<div class="tw"><table><thead><tr><th style="width:1%;white-space:nowrap">Sr. no</th><th>Name</th>' + (S.cat === 'all' ? '<th>Category</th>' : '') + '<th>Services</th><th>Assigned</th><th>Contacted</th><th>Paid</th></tr></thead><tbody>' +
        P.map((p, i) => '<tr><td class="muted num">' + (i + 1) + '</td><td><span class="own static">' + av(p) + esc(p.name) + '</span></td>' + (S.cat === 'all' ? '<td>' + ct(p.category) + '</td>' : '') + '<td>' + wsOf(p) + '</td><td>' + num(p.stats.assigned) + '</td><td>' + num(p.stats.contacted) + '</td><td>' + num(p.stats.won) + '</td></tr>').join('') +
        '</tbody></table></div>'
      : '<div class="muted">No salespeople yet.</div>') +
    '</div>';
  const cats: readonly Category[] = S.cat === 'all' ? CATS : [S.cat];
  const targetLabels: Record<'contacted' | 'won', string> = { contacted: 'Contacted target', won: 'Paid target' };
  const targetMetrics: readonly ('contacted' | 'won')[] = ['contacted', 'won'];
  h +=
    '<div class="blk"><h2>Monthly targets</h2>' +
    cats
      .map((c) => {
        const t = d.targets[c] ?? { contacted: 0, meetings: 0, won: 0 };
        return (
          '<div class="tgt" data-targets="' + c + '"><h3>' + esc(catName(c)) + '</h3>' +
          targetMetrics
            .map((m) => '<div><label for="t-' + c + '-' + m + '">' + targetLabels[m] + '</label><input class="inp sm num" id="t-' + c + '-' + m + '" type="number" min="0" max="10000" value="' + t[m] + '"></div>')
            .join('') +
          '<button class="btn" data-save-targets="' + c + '">Save</button></div>'
        );
      })
      .join('') +
    '<p class="hint">Shown to each salesperson as "of N" under Contacted and Paid in KPIs and Profile. Assigned has no target.</p></div>';
  return h;
}

function vWorkspaces(): string {
  const W = data().workspaces.filter(inCat);
  let h = head('Services', 'What your team sells', '<button class="btn dark" data-new="ws">' + PLUS + 'Add service</button>');
  h += W.length
    ? '<div class="tw"><table><thead><tr><th style="width:1%;white-space:nowrap">Sr. no</th><th>Service</th>' + (S.cat === 'all' ? '<th>Category</th>' : '') + '<th>Data</th><th>Salespeople</th><th>Leads</th><th>Claimed</th></tr></thead><tbody>' +
      W.map((w, i) => {
        const m = w.memberIds.length;
        return '<tr class="click" data-ws="' + esc(w.id) + '"><td class="muted num">' + (i + 1) + '</td><td><span class="wsn">' + esc(w.name) + '</span></td>' + (S.cat === 'all' ? '<td>' + ct(w.category) + '</td>' : '') + '<td class="muted">' +
          (w.listIds
            .map((i2) => {
              const l = list(i2);
              return l ? esc(l.name) : '';
            })
            .join(', ') || 'None') +
          '</td><td>' + num(m) + '</td><td>' + num(w.leadCount) + '</td><td>' + num(w.claimedCount) + '</td></tr>';
      }).join('') +
      '</tbody></table></div>'
    : '<div class="tw"><div class="empty"><b>No workspaces yet</b>Add one to start assigning leads.</div></div>';
  return h + '<p class="hint">Each service belongs to one category and only uses that category\'s lists and people. Select a row to manage it.</p>';
}

function vLists(): string {
  const d = data();
  const L = d.lists.filter(inCat);
  let h = head('Data', 'Imported lead files', '<button class="btn dark" data-new="list">' + PLUS + 'Import data</button>');
  h += L.length
    ? '<div class="tw"><table><thead><tr><th style="width:1%;white-space:nowrap">Sr. no</th><th>Data</th>' + (S.cat === 'all' ? '<th>Category</th>' : '') + '<th>File</th><th>Leads</th><th>Used in</th><th>Imported</th><th></th></tr></thead><tbody>' +
      L.map((l, i) => {
        const used = d.workspaces.filter((w) => w.listIds.indexOf(l.id) > -1);
        const ask = S.listConfirm === l.id;
        const acts = ask
          ? (l.assignedCount > 0
              ? '<div class="rel-ask"><span class="muted">' + num(l.assignedCount) + ' assigned. Release everyone and remove? Their notes on these leads are deleted.</span><span class="rel-btns"><button class="btn sm" data-lcancel>Keep</button><button class="btn sm danger" data-ldel="' + esc(l.id) + '" data-release="1">Release all and remove</button></span></div>'
              : '<span class="muted">Remove this data?</span><button class="btn sm" data-lcancel>Keep</button> <button class="btn sm danger" data-ldel="' + esc(l.id) + '">Remove</button>')
          : downloadBtn(l.id, 'invalid', 'Download invalid numbers (' + l.invalidCount + ')', ACT_ICON.warnDownload) + downloadBtn(l.id, 'clean', 'Download cleaned list', ACT_ICON.download) +
            iconBtn('data-ltoggle', l.id, l.archived ? 'Activate' : 'Deactivate', l.archived ? ACT_ICON.play : ACT_ICON.pause) + iconBtn('data-lask', l.id, 'Remove', ACT_ICON.trash, true);
        return '<tr' + (l.archived ? ' style="opacity:.62"' : '') + '><td class="muted num">' + (i + 1) + '</td><td style="font-weight:500">' + esc(l.name) +
          (l.archived ? ' <span class="muted" style="font-weight:400;font-size:12px;border:1px solid var(--line2);border-radius:6px;padding:1px 6px;margin-left:6px">Inactive</span>' : '') +
          '</td>' + (S.cat === 'all' ? '<td>' + ct(l.category) + '</td>' : '') + '<td class="muted num">' + esc(l.fileName) + '</td><td>' + num(l.leadCount) + (l.invalidCount > 0 ? '<div class="muted" style="font-size:12px">' + num(l.invalidCount) + ' invalid</div>' : '') + '</td><td><div class="chips">' +
          (used.length ? used.map(chip).join('') : '<span class="muted">Not in any workspace</span>') +
          '</div></td><td class="muted">' + when(l.createdAt) + '</td><td><div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap;align-items:center;min-width:162px">' + acts + '</div></td></tr>';
      }).join('') +
      '</tbody></table></div>'
    : '<div class="tw"><div class="empty"><b>No data yet</b>Import a CSV to add leads.</div></div>';
  return h + '<p class="hint">Data belongs to one category. It can only be added to that category\'s services. Deactivate stops new claims and keeps all work done; Remove deletes the data for good.</p>';
}

function serviceColumns(): { key: string; name: string }[] {
  const seen: Record<string, number | undefined> = {};
  const cols: { key: string; name: string }[] = [];
  data()
    .workspaces.filter(inCat)
    .forEach((w) => {
      if (!seen[w.key]) {
        seen[w.key] = 1;
        cols.push({ key: w.key, name: w.name });
      }
    });
  return cols;
}
type Contact = 'phone' | 'email' | 'website';
/** The contact details an admin can require, by category: Scale people are reached by phone; Reach stores by phone, email or website. */
function contactOptions(): { key: Contact; label: string }[] {
  const all: { key: Contact; label: string }[] = [{ key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'website', label: 'Website' }];
  return S.cat === 'scale' ? all.slice(0, 1) : all;
}
function activeHas(): Contact[] {
  const ok = contactOptions().map((o) => o.key);
  return S.leads.has.filter((k) => ok.indexOf(k) > -1);
}
const MAIN_NONE = '__none';
interface FilterOption {
  value: string;
  label: string;
  count?: number;
  /** A heading printed above this option. */
  heading?: string;
}
/** A filter dropdown on All leads, drawn like the rest of the page instead of with the browser's own list. */
function filterHtml(id: 'owner' | 'main', name: string, current: string, options: FilterOption[]): string {
  const open = S.leads.dd === id;
  const picked = options.find((o) => o.value === current) ?? options[0];
  const num = (n: number | undefined): string => (n === undefined ? '' : '<span class="dd-n">' + n.toLocaleString('en-IN') + '</span>');
  return (
    '<div class="lsel dd' + (open ? ' open' : '') + '"><button type="button" class="inp dd-btn" data-lf="' + id + '" aria-haspopup="listbox" aria-expanded="' + open + '" aria-label="' + esc(name + ': ' + (picked?.label ?? '')) + '">' +
    '<span class="dd-t">' + esc(picked?.label ?? '') + '</span>' + num(picked?.count) + '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></button>' +
    (open
      ? '<div class="dd-list" role="listbox" aria-label="' + esc(name) + '">' +
        options
          .map((o) => (o.heading ? '<div class="dd-h" role="presentation">' + esc(o.heading) + '</div>' : '') +
            '<button type="button" role="option" class="dd-o' + (o.value === current ? ' sel' : '') + '" data-lf-pick="' + id + '" data-v="' + esc(o.value) + '" aria-selected="' + (o.value === current) + '"><span class="dd-t">' + esc(o.label) + '</span>' + num(o.count) + '</button>')
          .join('') +
        '</div>'
      : '') +
    '</div>'
  );
}
/** The main-category dropdown; shown only once at least one lead has a main category. */
function mainSelectHtml(): string {
  const m = S.leads.mains;
  if (!m || m.categories.length === 0) return '';
  return filterHtml('main', 'Main category', S.leads.main, [
    { value: '', label: 'All categories' },
    ...m.categories.map((c) => ({ value: c.label, label: c.label, count: c.count })),
    ...(m.untagged > 0 ? [{ value: MAIN_NONE, label: 'Not tagged', count: m.untagged }] : []),
  ]);
}
/** Fetch the main categories for the current Scale/Reach/All choice; drop a stale pick that no longer exists. */
function loadMains(): void {
  const cat = S.cat;
  api<MainCategories>('GET', '/api/admin/leads/categories' + (cat === 'all' ? '' : '?category=' + cat))
    .then((m) => {
      if (cat !== S.cat) return;
      S.leads.mains = m;
      /* With no category tagged at all the dropdown is hidden, so no choice may stay active behind it. */
      const ok = S.leads.main === '' || (m.categories.length > 0 && ((S.leads.main === MAIN_NONE && m.untagged > 0) || m.categories.some((c) => c.label === S.leads.main)));
      if (!ok) {
        S.leads.main = '';
        S.leads.page = 1;
        loadLeads();
      }
      if (S.view === 'leads') render(true);
    })
    .catch(fail);
}
const OWNER_ANY = '__any';
const OWNER_NONE = '__none';
/** The "assigned to" dropdown: everyone who can hold leads, with how many each has. */
function ownerSelectHtml(): string {
  const o = S.leads.owners;
  if (!o) return '';
  return filterHtml('owner', 'Assigned to', S.leads.owner, [
    { value: '', label: 'Anyone or no one' },
    { value: OWNER_ANY, label: 'All assigned', count: o.assigned },
    { value: OWNER_NONE, label: 'Not assigned', count: o.unassigned },
    ...o.people.map((p, i) => ({ value: p.id, label: p.name, count: p.count, ...(i === 0 ? { heading: 'Assigned to' } : {}) })),
  ]);
}
/** Fetch who holds leads for the current Scale/Reach/All choice; drop a picked person who is not in it. */
function loadOwners(): void {
  const cat = S.cat;
  api<LeadOwners>('GET', '/api/admin/leads/owners' + (cat === 'all' ? '' : '?category=' + cat))
    .then((o) => {
      if (cat !== S.cat) return;
      S.leads.owners = o;
      const picked = S.leads.owner;
      if (picked && picked !== OWNER_ANY && picked !== OWNER_NONE && !o.people.some((p) => p.id === picked)) {
        S.leads.owner = '';
        S.leads.page = 1;
        loadLeads();
      }
      if (S.view === 'leads') render(true);
    })
    .catch(fail);
}
/** Opens one of the All leads dropdowns ('' closes them). */
function openFilter(id: LeadsState['dd']): void {
  S.leads.dd = id;
  const searching = document.activeElement?.id === 'lq';
  render(searching);
}
/** Puts an open filter away without redrawing, so that focus stays where the keyboard just moved it. */
function dropFilterList(): void {
  S.leads.dd = '';
  document.querySelectorAll('.lsel.open').forEach((box) => {
    box.classList.remove('open');
    box.querySelector('.dd-list')?.remove();
    box.querySelector('[data-lf]')?.setAttribute('aria-expanded', 'false');
  });
}
document.addEventListener('focusin', (e) => {
  if (S.leads.dd && e.target instanceof Element && !e.target.closest('.lsel')) dropFilterList();
});
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  const box = t.closest('.lsel');
  if (!box) return;
  const id: LeadsState['dd'] = box.querySelector<HTMLElement>('[data-lf]')?.dataset['lf'] === 'main' ? 'main' : 'owner';
  if (e.key === 'Escape' && S.leads.dd) {
    e.preventDefault();
    dropFilterList();
    box.querySelector<HTMLElement>('[data-lf]')?.focus();
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  if (S.leads.dd !== id) openFilter(id);
  const options = [...document.querySelectorAll<HTMLElement>('[data-lf-pick="' + id + '"]')];
  const at = options.indexOf(t);
  const step = e.key === 'ArrowDown' ? 1 : -1;
  const selected = options.findIndex((o) => o.getAttribute('aria-selected') === 'true');
  const next = at < 0 ? Math.max(0, selected) : (at + step + options.length) % options.length;
  options[next]?.focus();
});
function vLeads(): string {
  const cols = serviceColumns();
  const st = S.leads;
  const res = st.res;
  const isScale = S.cat === 'scale';
  const picks = ownerSelectHtml() + mainSelectHtml();
  let h = head('All leads', 'Who owns each lead, per service');
  h += '<div class="sb"><label class="search"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg><input id="lq" type="search" placeholder="Search leads" value="' + esc(st.q) + '" aria-label="Search leads"></label>' +
    (picks ? '<div class="lsels">' + picks + '</div>' : '') +
    '<div class="lhas" role="group" aria-label="Must have"><span class="muted">Must have</span>' +
    contactOptions().map((o) => '<button type="button" class="lh' + (activeHas().indexOf(o.key) > -1 ? ' on' : '') + '" data-lhas="' + o.key + '" aria-pressed="' + (activeHas().indexOf(o.key) > -1) + '">' + o.label + '</button>').join('') +
    '</div></div>';
  if (!res) return h + '<div class="tw"><div class="empty">Loading</div></div>';
  const leadHead = isScale ? '<th>Person</th><th>Company</th><th>Job Title</th>' : S.cat === 'all' ? '<th>Lead</th><th>Company / Area</th><th>Category</th>' : '<th>Store</th><th>Area</th>';
  h +=
    '<div class="tw"><table><thead><tr><th style="width:1%;white-space:nowrap">Sr. no</th>' + leadHead + cols.map((c) => '<th>' + esc(c.name) + '</th>').join('') + '</tr></thead><tbody>' +
    (res.leads.length
      ? res.leads
          .map((l, i) => {
            const leadCols = isScale
              ? '<td style="font-weight:500">' + esc(l.name) + '</td><td>' + esc(l.company || '—') + '</td><td class="muted">' + esc(l.jobTitle || '—') + '</td>'
              : S.cat === 'all'
                ? '<td style="font-weight:500">' + esc(l.name) + '</td><td class="muted">' + esc(l.category === 'scale' ? l.company || l.area : l.area) + '</td><td>' + ct(l.category) + '</td>'
                : '<td style="font-weight:500">' + esc(l.name) + '</td><td class="muted">' + esc(l.area) + '</td>';
            return (
              '<tr><td class="muted num">' + ((res.page - 1) * res.pageSize + i + 1) + '</td>' + leadCols +
              cols
                .map((c) => {
                  const w = ws(l.category + '-' + c.key);
                  if (!w) return '<td class="muted" title="Not offered in ' + esc(catName(l.category)) + '">&ndash;</td>';
                  const o = l.owners[c.key];
                  return (
                    '<td><button class="own' + (o ? '' : ' none') + '" data-own="' + esc(l.id) + '|' + esc(w.id) + '" aria-label="Change owner for ' + esc(l.name) + ' in ' + esc(w.name) + '">' +
                    (o
                      ? '<span class="av">' + esc(o.name.split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase()) + '</span>' + esc(o.name.split(' ')[0])
                      : 'Unassigned') +
                    '</button></td>'
                  );
                })
                .join('') +
              '</tr>'
            );
          })
          .join('')
      : '<tr><td colspan="' + (5 + cols.length) + '"><div class="empty"><b>No leads match</b>Try a different search or filter.</div></td></tr>') +
    '</tbody></table></div>';
  const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
  h += '<div class="pager"><span>' + res.total.toLocaleString('en-IN') + ' leads</span><button class="btn sm" data-lpage="-1"' + (res.page <= 1 ? ' disabled' : '') + '>Previous</button><span class="num">' + res.page + ' / ' + pages + '</span><button class="btn sm" data-lpage="1"' + (res.page >= pages ? ' disabled' : '') + '>Next</button></div>';
  return h + '<p class="hint">Click an owner to reassign or release that lead. A dash means the category does not offer that service. Salespeople never see these names.</p>';
}
function loadLeads(keepFocus?: boolean): void {
  const st = S.leads;
  const q = st.q;
  const page = st.page;
  const has = activeHas().join(',');
  const main = st.main;
  const owner = st.owner;
  api<LeadsPage>('GET', '/api/admin/leads?' + (S.cat === 'all' ? '' : 'category=' + S.cat + '&') + 'q=' + encodeURIComponent(q) + '&has=' + has + '&main=' + encodeURIComponent(main) + '&owner=' + encodeURIComponent(owner) + '&page=' + page)
    .then((res) => {
      if (q !== S.leads.q || page !== S.leads.page || has !== activeHas().join(',') || main !== S.leads.main || owner !== S.leads.owner) return;
      S.leads.res = res;
      if (S.view === 'leads') render(keepFocus);
    })
    .catch(fail);
}

const ACT_ICON = {
  swap: '<path d="M6 8h12l-3-3M18 16H6l3 3"/>',
  pencil: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14.5 7.5l3 3"/>',
  services: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  key: '<circle cx="8" cy="15" r="3.5"/><path d="M10.5 12.5L19 4M16 7l2.5 2.5M13.5 9.5L15 11"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  pause: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',
  play: '<circle cx="12" cy="12" r="8.5"/><path d="M10.5 9l4.5 3-4.5 3z"/>',
  trash: '<path d="M5 7h14M9 7V5h6v2M7 7l.8 12h8.4L17 7M10 11v5M14 11v5"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/>',
  warnDownload: '<path d="M12 3v8M8.5 7.5L12 11l3.5-3.5"/><path d="M12 14.5l-6.5 5.5h13z"/><path d="M12 16.8v1.4"/>',
};
/** A boxless icon button; the label shows on hover and is read out by screen readers. */
function iconBtn(attr: string, id: string, label: string, paths: string, danger?: boolean): string {
  return '<button type="button" class="ib' + (danger ? ' danger' : '') + '" ' + attr + '="' + esc(id) + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg></button>';
}

/** A boxless icon link that downloads one of a list's CSV files. */
function downloadBtn(listId: string, kind: 'invalid' | 'clean', label: string, paths: string): string {
  return '<a class="ib" href="/api/admin/lists/' + encodeURIComponent(listId) + '/download?kind=' + kind + '" download title="' + esc(label) + '" aria-label="' + esc(label) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg></a>';
}

function vTeam(): string {
  const d = data();
  const P = d.people.filter(pInCat);
  let h = head('Team', 'Everyone who can sign in', '<button class="btn" data-new="coupon">' + PLUS + 'New coupon</button> <button class="btn dark" data-new="person">' + PLUS + 'Invite member</button>');
  h +=
    '<div class="tw"><table><thead><tr><th style="width:1%;white-space:nowrap">Sr. no</th><th>Name</th><th>Role</th><th>Category</th><th>Services</th><th>Coupons</th><th>Status</th><th></th></tr></thead><tbody>' +
    P.map((p, i) => {
      const self = p.id === d.me.id;
      return (
        '<tr><td class="muted num">' + (i + 1) + '</td><td><span class="own static">' + av(p) + '<span>' + esc(p.name) + '<br><small class="muted">' + esc(p.email) + '</small></span></span></td><td class="role">' + ROLE_NAME[p.role] + '</td><td>' + (p.role === 'superadmin' ? ct(null) : ct(p.category)) + '</td><td>' + wsOf(p) + '</td>' +
        '<td>' + (p.role === 'sales' ? '<button type="button" class="btn sm pl-btn" data-clients="' + esc(p.id) + '" title="Paying clients" aria-label="' + esc(p.name) + ', ' + p.coupons.clients.length + ' paying clients"><span class="num">' + p.coupons.clients.length + '</span><span class="v-chip">' + RUPEE + '</span></button>' + (p.coupons.codes.length ? '<div><small class="muted">' + p.coupons.codes.map(esc).join(', ') + '</small></div>' : '') : '<span class="muted">-</span>') + '</td>' +
        '<td><span class="dotl' + (p.active && !p.invited ? '' : ' off') + '"><i></i>' + (!p.active ? 'Deactivated' : p.invited ? 'Invited' : 'Active') + '</span></td>' +
        '<td style="text-align:right;white-space:nowrap"><span class="acts">' +
        (S.userConfirm === p.id
          ? '<span class="muted">Delete ' + esc(p.name) + ' for good?</span> <button class="btn sm" data-ucancel>Keep</button> <button class="btn sm danger" data-udel="' + esc(p.id) + '">Delete</button>'
          : iconBtn('data-rename', p.id, 'Edit name', ACT_ICON.pencil) +
            (p.role === 'superadmin' ? '' : iconBtn('data-chcat', p.id, 'Change category', ACT_ICON.swap)) +
            (p.role === 'sales' ? iconBtn('data-editpeople', p.id, 'Services', ACT_ICON.services) : '') +
            (self
              ? ''
              : iconBtn('data-reset', p.id, p.invited ? 'Invite link' : 'Reset password', p.invited ? ACT_ICON.link : ACT_ICON.key) +
                iconBtn('data-toggle', p.id, p.active ? 'Deactivate' : 'Reactivate', p.active ? ACT_ICON.pause : ACT_ICON.play) +
                iconBtn('data-uask', p.id, 'Delete', ACT_ICON.trash, true))) +
        '</span>' +
        '</td></tr>'
      );
    }).join('') +
    '</tbody></table></div>';
  return h + '<p class="hint">A salesperson belongs to one category and can only see that category\'s data. Managers can look at the team and leads in their category (or both) but cannot change anything. Superadmins see both. Delete removes a person for good. If they own leads, you choose to give them all to someone else or release them.</p>';
}

function reportMonth(): string {
  return S.report.y + '-' + String(S.report.m + 1).padStart(2, '0');
}
function isCurrentMonth(): boolean {
  return S.report.y === NOW.getFullYear() && S.report.m === NOW.getMonth();
}
function vReports(): string {
  let h = head('Reports', 'Monthly report');
  const href = '/api/admin/reports/monthly?month=' + reportMonth() + (S.cat === 'all' ? '' : '&category=' + S.cat);
  h +=
    '<div class="rep"><div class="rep-month" role="group" aria-label="Month"><button type="button" class="rep-arrow" data-rmonth="-1" aria-label="Previous month"><svg viewBox="0 0 8 14" aria-hidden="true"><path d="M7 1L1 7l6 6"/></svg></button>' +
    '<b class="rep-label">' + MONTHS[S.report.m] + ' ' + S.report.y + '</b>' +
    '<button type="button" class="rep-arrow" data-rmonth="1" aria-label="Next month"' + (isCurrentMonth() ? ' disabled' : '') + '><svg viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6"/></svg></button></div>' +
    '<p class="muted rep-scope">' + (S.cat === 'all' ? 'Scale and Reach' : esc(catName(S.cat))) + '. Change this with the category switch on the left.</p>' +
    '<a class="btn dark rep-dl" href="' + href + '" download>Download CSV</a></div>';
  h +=
    '<div class="blk"><h2>What is in the file</h2><ul class="act">' +
    '<li><span>One row for every salesperson in every service, including people who did nothing that month.</span></li>' +
    '<li><span>Assigned: leads claimed in the month. Contacted: leads that first moved out of New in the month.</span></li>' +
    '<li><span>Didn\'t Pick, Follow Up, Meetings, Paid, Lost and Invalid: leads that reached that stage in the month.</span></li>' +
    '<li><span>Open now: leads the person still owns that are not Paid, Lost or Invalid.</span></li>' +
    '<li><span>A Total row after each service and a final row for everything.</span></li></ul></div>';
  return h;
}
/* ---------- notifications to salespeople ---------- */
const AUDIENCES: readonly Audience[] = ['both', 'scale', 'reach'];
function audienceName(a: Audience): string {
  return a === 'both' ? 'Scale and Reach' : catName(a);
}
function vNotify(): string {
  const N = S.notify;
  const sent = data().announcements;
  let h = head('Notifications', 'Write to salespeople');
  h +=
    '<div class="blk nf"><span class="fl" style="margin-top:0">Send to</span><div class="seg">' +
    AUDIENCES.map((a) => '<button type="button" data-na="' + a + '" aria-pressed="' + (N.audience === a) + '">' + (a === 'both' ? 'Both' : esc(catName(a))) + '</button>').join('') +
    '</div><p class="hint">' + (N.audience === 'both' ? 'Every active salesperson in Scale and Reach' : 'Only active salespeople in ' + esc(catName(N.audience))) + ' will see it in their notifications.</p>' +
    '<label class="fl" for="n-subject">Subject</label><input class="inp" id="n-subject" type="text" maxlength="120" placeholder="e.g. New leads added to Website" value="' + esc(N.subject) + '">' +
    '<label class="fl" for="n-body">Message</label><textarea class="inp nf-body" id="n-body" maxlength="2000" rows="6" placeholder="Write the message">' + esc(N.body) + '</textarea>' +
    '<p class="err" role="alert">' + esc(N.error) + '</p><button class="btn dark" data-nsend' + (N.busy ? ' disabled' : '') + '>' + (N.busy ? 'Sending' : 'Send notification') + '</button></div>';
  h += '<div class="blk"><h2>Sent</h2>';
  h += sent.length
    ? '<div class="tw"><table><thead><tr><th style="width:1%;white-space:nowrap">Sr. no</th><th>Subject</th><th>To</th><th>Reached</th><th>Sent</th><th></th></tr></thead><tbody>' +
      sent
        .map((a, i) => {
          const ask = N.confirm === a.id;
          const acts = ask
            ? '<span class="muted">Take it back from everyone?</span><button class="btn sm" data-nkeep>Keep</button> <button class="btn sm danger" data-ndel="' + esc(a.id) + '">Remove</button>'
            : iconBtn('data-nask', a.id, 'Remove', ACT_ICON.trash, true);
          return '<tr><td class="muted num">' + (i + 1) + '</td><td><b style="font-weight:500">' + esc(a.subject) + '</b><div class="muted nf-prev">' + esc(a.body) + '</div></td><td>' + esc(audienceName(a.audience)) + '</td><td class="num">' + num(a.reach) + '</td><td class="muted num">' +
            esc(new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + (a.by ? ' · ' + esc(a.by) : '') + '</td><td>' + acts + '</td></tr>';
        })
        .join('') +
      '</tbody></table></div>'
    : '<div class="empty"><b>Nothing sent yet</b>Notifications you send show here.</div>';
  return h + '</div>';
}
const VIEWS: Record<View, () => string> = { overview: vOverview, workspaces: vWorkspaces, lists: vLists, leads: vLeads, team: vTeam, reports: vReports, notify: vNotify };
function render(keepFocus?: boolean): void {
  nav();
  const active = document.activeElement;
  const searching = active?.id === 'lq';
  const filter = active instanceof HTMLElement ? active.dataset['lf'] : undefined;
  el('view').innerHTML = VIEWS[S.view]();
  if (filter) document.querySelector<HTMLElement>('[data-lf="' + filter + '"]')?.focus();
  if (keepFocus && searching && S.view === 'leads') {
    const i = document.getElementById('lq');
    if (i instanceof HTMLInputElement) {
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    }
  }
}
function reload(then?: () => void): Promise<void> {
  return api<Bootstrap>('GET', '/api/admin/bootstrap')
    .then((d) => {
      D = d;
      if (then) then();
      render();
      if (S.drawerId && !el('drawer').hidden) openDrawer(S.drawerId);
    })
    .catch(fail);
}
function goto(view: View): void {
  S.view = view;
  S.userConfirm = null;
  if (view === 'notify') {
    S.notify.audience = S.cat === 'all' ? 'both' : S.cat;
    S.notify.error = '';
    S.notify.confirm = null;
  }
  closeAll();
  S.leads.dd = '';
  if (view === 'leads') {
    S.leads.res = null;
    S.leads.page = 1;
    render();
    loadLeads();
    loadMains();
    loadOwners();
  } else render();
  window.scrollTo(0, 0);
}

/* ---------- drawer: one service ---------- */
function pickRows(items: PickItem[], sel: string[], key: string): string {
  const allOn = items.length > 0 && items.every((it) => sel.indexOf(it.id) > -1);
  const all = items.length > 1 && /^(wss|lists|members)$/.test(key) ? '<button type="button" class="pk" data-pk="' + key + '|*" aria-pressed="' + allOn + '"><span class="cb"></span><span><b>Select all</b></span></button>' : '';
  return items.length
    ? '<div class="pick">' + all + items.map((it) => '<button type="button" class="pk" data-pk="' + key + '|' + esc(it.id) + '" aria-pressed="' + (sel.indexOf(it.id) > -1) + '"><span class="cb"></span><span>' + esc(it.name) + '</span></button>').join('') + '</div>'
    : '<p class="hint">Nothing in this category yet.</p>';
}
function openDrawer(id: string): void {
  const d = data();
  const w = ws(id);
  if (!w) {
    closeAll();
    return;
  }
  S.drawerId = id;
  let F = S.form.drawer;
  if (!F || F.id !== id) {
    F = { id, lists: w.listIds.slice(), members: w.memberIds.slice(), confirm: false, error: '' };
    S.form.drawer = F;
  }
  el('drawer').innerHTML =
    '<div class="dh"><h3>' + esc(w.name) + ' ' + ct(w.category) + '</h3><button class="x" data-close aria-label="Close">&times;</button></div><div class="db">' +
    '<div class="kv"><div><b>' + w.leadCount + '</b><span>Leads</span></div><div><b>' + w.claimedCount + '</b><span>Claimed</span></div><div><b>' + w.memberIds.length + '</b><span>Salespeople</span></div></div>' +
    '<h4>' + esc(catName(w.category)) + ' data</h4>' + pickRows(d.lists.filter((l) => l.category === w.category).map((l) => ({ id: l.id, name: l.name + ' (' + l.leadCount + ')' })), F.lists, 'dlists') +
    '<h4>' + esc(catName(w.category)) + ' salespeople</h4>' + pickRows(d.people.filter((p) => p.role === 'sales' && p.category === w.category && p.active).map((p) => ({ id: p.id, name: p.name })), F.members, 'dmembers') +
    '<h4>Pipeline stages</h4><div class="stg">' + STAGE_LIST.map((s) => '<span>' + s + '</span>').join('') + '</div>' +
    '<p class="err" id="drawer-err" role="alert">' + esc(F.error) + '</p></div>' +
    '<div class="df">' +
    (F.confirm
      ? '<span class="muted" style="margin-right:auto;align-self:center">Remove this service?</span><button class="btn" data-cancel-remove>Keep</button><button class="btn danger" data-confirm-remove>Remove</button>'
      : '<button class="btn danger" data-remove-ws style="margin-right:auto">Remove</button><button class="btn dark" data-save-ws>Save changes</button>') +
    '</div>';
  el('drawer').hidden = false;
  el('scrim').hidden = false;
}
function closeAll(): void {
  el('drawer').hidden = true;
  el('modal').hidden = true;
  el('scrim').hidden = true;
  S.drawerId = null;
  S.form.drawer = null;
  closeMenu();
}

/* ---------- modals ---------- */
function singleCat(c: FormCat): Category {
  return c === 'both' ? dc() : c;
}
function catSeg(cur: FormCat, withBoth?: boolean): string {
  const options: FormCat[] = withBoth ? [...CATS, 'both'] : [...CATS];
  return '<div class="seg">' + options.map((c) => '<button type="button" data-fc="' + c + '" aria-pressed="' + (cur === c) + '">' + (c === 'both' ? 'Both' : esc(catName(c))) + '</button>').join('') + '</div>';
}
function dayKey(d: Date): string {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
/** A month grid for choosing the coupon's last day. Days before today cannot be picked. */
function calHtml(c: CouponForm): string {
  const todayKey = dayKey(new Date());
  const lead = (new Date(c.calY, c.calM, 1).getDay() + 6) % 7;
  const days = new Date(c.calY, c.calM + 1, 0).getDate();
  const nowY = new Date().getFullYear();
  const nowM = new Date().getMonth();
  const atStart = c.calY < nowY || (c.calY === nowY && c.calM <= nowM);
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const key = dayKey(new Date(c.calY, c.calM, d));
    const past = key < todayKey;
    cells += '<button type="button" class="dp-d' + (key === c.expiry ? ' sel' : '') + (key === todayKey ? ' now' : '') + '" data-cp-day="' + key + '"' + (past ? ' disabled' : '') + '>' + d + '</button>';
  }
  return (
    '<div class="dp"><div class="dp-h"><button type="button" class="dp-nav" data-cp-nav="-1" aria-label="Previous month"' + (atStart ? ' disabled' : '') + '>&#8249;</button>' +
    '<b>' + MONTHS[c.calM] + ' ' + c.calY + '</b><button type="button" class="dp-nav" data-cp-nav="1" aria-label="Next month">&#8250;</button></div>' +
    '<div class="dp-w"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="dp-g">' + cells + '</div></div>'
  );
}
function expiryLabel(key: string): string {
  return new Date(key + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function mh(x: string): string {
  return '<div class="dh" style="border:0;padding-bottom:6px"><h3>' + x + '</h3><button class="x" data-close aria-label="Close">&times;</button></div>';
}
function dc(): Category {
  return S.cat === 'all' ? 'scale' : S.cat;
}
function wsPick(cat: Category): PickItem[] {
  return data()
    .workspaces.filter((w) => w.category === cat)
    .map((w) => ({ id: w.id, name: w.name }));
}
function salesPick(cat: Category): PickItem[] {
  return data()
    .people.filter((p) => p.role === 'sales' && p.category === cat && p.active)
    .map((p) => ({ id: p.id, name: p.name }));
}
function listPick(cat: Category): PickItem[] {
  return data()
    .lists.filter((l) => l.category === cat)
    .map((l) => ({ id: l.id, name: l.name + ' (' + l.leadCount + ')' }));
}
/** The sentence above the link: copy it yourself, or press the button to email it. */
function inviteBody(name: string, email: string, canEmail: boolean, reset: boolean): string {
  const what = reset ? 'a new password' : 'their own password';
  return canEmail
    ? 'Copy this link and send it to ' + name + ', or email it to ' + email + ' with the button below. They open it and choose ' + what + '.'
    : 'Copy this link and send it to ' + name + '. They open it and choose ' + what + '. Email is not set up yet.';
}
function newForm(): ModalForm {
  return { error: '', busy: false, id: '', name: '', email: '', role: 'sales', cat: dc(), members: [], lists: [], wss: [], csv: '', xlsx: '', zip: '', fileName: '', title: '', body: '', link: '', userId: '', canEmail: false, sent: false, hand: { action: 'delete', mode: 'reassign', to: '', dd: false }, coupon: { code: '', kind: 'percent', value: '', months: '', expiry: '', max: '', note: '', calOpen: false, dd: '', calY: new Date().getFullYear(), calM: new Date().getMonth() } };
}
function loadCouponRows(userId: string): void {
  api<{ coupons: { id: string; code: string; userId: string; payingClients: number; note: string }[] }>('GET', '/api/admin/coupons')
    .then((res) => {
      if (S.modal !== 'clients' || S.form.m?.id !== userId) return;
      couponRows = res.coupons.filter((c) => c.userId === userId).map((c) => ({ id: c.id, code: c.code, payingClients: c.payingClients, note: c.note }));
      paintModal();
    })
    .catch(() => undefined);
}

/** The coupons of the salesperson whose Paying clients popup is open, and the one waiting for a remove confirmation. */
let couponRows: { id: string; code: string; payingClients: number; note: string }[] = [];
let couponConfirm = '';
/** The coupon whose note is being edited ('' for none) and what is typed so far. */
let noteEditing = '';
let noteDraft = '';
let noteBusy = false;
let noteError = '';

/** Opens the choice for what happens to the leads of someone who owns some and is being deleted or deactivated. */
function openHandover(personId: string, action: 'delete' | 'deactivate'): void {
  const p = person(personId);
  if (!p) return;
  const F = newForm();
  F.id = p.id;
  F.name = p.name;
  F.hand.action = action;
  F.hand.to = '';
  S.modal = 'handover';
  S.form.m = F;
  paintModal();
  el('scrim').hidden = false;
  el('modal').hidden = false;
}
/** Active salespeople who could take over this person's leads: same category and in every service those leads are in. */
function takersOf(p: Person): Person[] {
  return data().people.filter(
    (t) => t.id !== p.id && t.role === 'sales' && t.active && t.category === p.category && p.ownedWorkspaceIds.every((w) => t.workspaceIds.includes(w)),
  );
}
function handoverHtml(F: ModalForm): string {
  const p = person(F.id);
  if (!p) return '';
  const H = F.hand;
  const del = H.action === 'delete';
  const takers = takersOf(p);
  const reassign = H.mode === 'reassign';
  const noun = p.owned === 1 ? 'lead' : 'leads';
  const modes: [string, string][] = [['reassign', 'Give to someone'], ['release', 'Release to unassigned']];
  const body =
    '<div class="mb"><p class="hint" style="margin-top:0">' + esc(p.name) + ' owns <b>' + p.owned + ' ' + noun + '</b>' + (p.ownedPaid ? ' (' + p.ownedPaid + ' paid)' : '') + '. Choose what happens to ' + (p.owned === 1 ? 'it' : 'them') + ' before ' + (del ? 'they are deleted' : 'they are deactivated') + '.</p>' +
    '<div class="seg">' + modes.map((m) => '<button type="button" data-ho-mode="' + m[0] + '" aria-pressed="' + (H.mode === m[0]) + '">' + m[1] + '</button>').join('') + '</div>' +
    (reassign
      ? takers.length
        ? '<span class="fl">Give all ' + p.owned + ' to</span>' + ddHtml('hoTo', H.to, takers.map((t): [string, string] => [t.id, t.name]), H.dd, 'Choose a salesperson') +
          /* room under the field so the open list is not cut off by the dialog */
          (H.dd ? '<div style="height:' + Math.min(takers.length, 5) * 38 + 'px" aria-hidden="true"></div>' : '') +
          '<p class="hint">Each lead keeps its stage, follow-up date and notes, and gets a line saying it came from ' + esc(p.name) + '.</p>'
        : '<p class="hint">No one else is active in every service ' + esc(p.name) + ' works in. Add someone to those services first, or release the leads.</p>'
      : '<p class="hint">All ' + p.owned + ' ' + noun + ' go back to the unassigned pool for anyone to claim. Notes and progress on ' + (p.owned === 1 ? 'it are' : 'them are') + ' removed' + (p.ownedPaid ? ', and the ' + p.ownedPaid + ' paid ' + (p.ownedPaid === 1 ? 'lead leaves' : 'leads leave') + ' the reports' : '') + '.</p>') +
    '<p class="err" role="alert">' + esc(F.error) + '</p></div>';
  const label = (reassign ? 'Give leads and ' : 'Release leads and ') + (del ? 'delete' : 'deactivate');
  const blocked = F.busy || (reassign && !H.to);
  return mh((del ? 'Delete ' : 'Deactivate ') + esc(p.name)) + body + '<div class="df"><button class="btn" data-close>Cancel</button><button class="btn danger" data-ho-go' + (blocked ? ' disabled' : '') + '>' + (F.busy ? 'One moment' : label) + '</button></div>';
}
function runHandover(F: ModalForm): void {
  const p = person(F.id);
  if (!p) return;
  const H = F.hand;
  const del = H.action === 'delete';
  const taker = H.mode === 'reassign' ? person(H.to) : undefined;
  if (H.mode === 'reassign' && !taker) {
    F.error = 'Choose who gets the leads.';
    return paintModal();
  }
  F.error = '';
  F.busy = true;
  paintModal();
  const url = '/api/admin/users/' + encodeURIComponent(p.id);
  const req = del
    ? api<unknown>('DELETE', url + '?leads=' + H.mode + (taker ? '&to=' + encodeURIComponent(taker.id) : ''))
    : api<unknown>('PATCH', url, { active: false, leads: taker ? { mode: 'reassign', to: taker.id } : { mode: 'release' } });
  const what = p.owned + (p.owned === 1 ? ' lead ' : ' leads ') + (taker ? 'given to ' + taker.name : 'released');
  req
    .then(() => {
      S.form.m = null;
      el('modal').hidden = true;
      el('scrim').hidden = true;
      return reload(() => {
        S.view = 'team';
      }).then(() => toast(p.name + (del ? ' deleted' : ' deactivated') + ', ' + what));
    })
    .catch((err: unknown) => {
      F.busy = false;
      F.error = messageOf(err, 'Something went wrong.');
      paintModal();
    });
}

function openModal(kind: 'ws' | 'list' | 'person'): void;
function openModal(kind: 'editpeople' | 'rename' | 'category' | 'clients', personId: string): void;
function openModal(kind: 'coupon', personId?: string): void;
function openModal(kind: 'link', info: LinkInfo): void;
function openModal(kind: ModalKind, extra?: string | LinkInfo): void {
  const F = newForm();
  if (kind === 'editpeople' || kind === 'rename' || kind === 'category') {
    const p = typeof extra === 'string' ? person(extra) : undefined;
    if (!p) return;
    F.id = p.id;
    F.name = p.name;
    F.role = p.role;
    F.cat = p.category ?? (p.role === 'manager' ? 'both' : dc());
    F.wss = p.workspaceIds.slice();
  } else if (kind === 'link') {
    if (typeof extra !== 'object') return;
    Object.assign(F, extra);
  } else if (kind === 'clients') {
    const p = typeof extra === 'string' ? person(extra) : undefined;
    if (!p) return;
    F.id = p.id;
    F.name = p.name;
    couponRows = [];
    couponConfirm = '';
    noteEditing = '';
    noteError = '';
    loadCouponRows(p.id);
  } else if (kind === 'coupon') {
    F.userId = typeof extra === 'string' ? extra : '';
  }
  S.modal = kind;
  S.form.m = F;
  paintModal();
  el('scrim').hidden = false;
  el('modal').hidden = false;
  const f = el('modal').querySelector<HTMLInputElement>('input[type=text],input[type=email]');
  if (f) f.focus();
}
/** A dropdown that matches the rest of the page, in place of the browser's own list. */
function ddHtml(id: string, current: string, options: [string, string][], open: boolean, placeholder: string): string {
  const label = options.find(([v]) => v === current)?.[1] ?? placeholder;
  return (
    '<div class="dd' + (open ? ' open' : '') + '"><button type="button" class="inp dd-btn' + (current ? '' : ' ph') + '" data-dd="' + id + '" aria-haspopup="listbox" aria-expanded="' + open + '"><span>' + esc(label) + '</span><svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></button>' +
    (open
      ? '<div class="dd-list" role="listbox">' +
        options.map(([v, l]) => '<button type="button" role="option" class="dd-o' + (v === current ? ' sel' : '') + '" data-dd-pick="' + id + '" data-v="' + esc(v) + '" aria-selected="' + (v === current) + '">' + esc(l) + '</button>').join('') +
        '</div>'
      : '') +
    '</div>'
  );
}

function syncFields(): void {
  const F = S.form.m;
  if (!F) return;
  const name = document.getElementById('f-name');
  if (name instanceof HTMLInputElement) F.name = name.value;
  const email = document.getElementById('f-email');
  if (email instanceof HTMLInputElement) F.email = email.value;
  const field = (id: string): string | null => {
    const n = document.getElementById(id);
    return n instanceof HTMLInputElement || n instanceof HTMLSelectElement ? n.value : null;
  };
  if (S.modal === 'coupon') {
    F.userId = field('cp-user') ?? F.userId;
    F.coupon.code = field('cp-code') ?? F.coupon.code;
    const kind = field('cp-kind');
    if (kind === 'percent' || kind === 'amount') F.coupon.kind = kind;
    F.coupon.value = field('cp-value') ?? F.coupon.value;
    F.coupon.months = field('cp-months') ?? F.coupon.months;
    F.coupon.expiry = field('cp-expiry') ?? F.coupon.expiry;
    F.coupon.max = field('cp-max') ?? F.coupon.max;
    const note = document.getElementById('cp-note');
    if (note instanceof HTMLTextAreaElement) F.coupon.note = note.value;
  }
}
/** The salesperson's coupons, each with a Remove button. A coupon that clients paid with cannot be removed. */
function couponListHtml(): string {
  if (couponRows.length === 0) return '';
  return (
    '<span class="fl">Coupons</span><div class="cp-list">' +
    couponRows
      .map((c) => {
        const used = c.payingClients > 0;
        const action = couponConfirm === c.id
          ? '<span class="muted">Turn off and remove?</span><button type="button" class="btn sm" data-cp-keep>Keep</button><button type="button" class="btn sm danger" data-cp-rm-yes="' + esc(c.id) + '">Remove</button>'
          : (used ? '<small class="muted">Clients have paid with it</small>' : '') +
            iconBtn('data-cp-note', c.id, 'Edit note for ' + c.code, ACT_ICON.pencil) +
            (used ? '' : iconBtn('data-cp-rm', c.id, 'Remove coupon ' + c.code, ACT_ICON.trash, true));
        const note = noteEditing === c.id
          ? '<div class="cp-note-edit"><textarea class="inp nf-body" id="cp-note-edit" maxlength="500" rows="3" placeholder="A note for the salesperson, shown under the code">' + esc(noteDraft) + '</textarea>' +
            '<p class="err" role="alert">' + esc(noteError) + '</p><div class="cp-note-btns"><button type="button" class="btn sm" data-cp-note-cancel>Cancel</button><button type="button" class="btn sm dark" data-cp-note-save="' + esc(c.id) + '"' + (noteBusy ? ' disabled' : '') + '>' + (noteBusy ? 'Saving' : 'Save note') + '</button></div></div>'
          : c.note
            ? '<div class="cp-note muted">' + esc(c.note) + '</div>'
            : '';
        return '<div class="cp-item cp-col"><div class="cp-line"><span class="tag-chip">' + esc(c.code) + '</span><span class="cp-act">' + action + '</span></div>' + note + '</div>';
      })
      .join('') +
    '</div><p class="hint">Removing turns the code off in BrandBasket and takes it off Fynix. The note shows under the code on the salesperson\'s Coupons tab.</p>'
  );
}

function paintModal(): void {
  const F = S.form.m;
  const k = S.modal;
  if (!F) return;
  let h = '';
  const foot = (label: string, save: string): string =>
    '<p class="err" role="alert">' + esc(F.error) + '</p></div><div class="df"><button class="btn" data-close>Cancel</button><button class="btn dark" data-save="' + save + '"' + (F.busy ? ' disabled' : '') + '>' + (F.busy ? 'One moment' : label) + '</button></div>';
  if (k === 'ws') {
    h =
      mh('Add service') + '<div class="mb"><label class="fl" for="f-name" style="margin-top:6px">Name</label><input class="inp" id="f-name" type="text" maxlength="40" placeholder="e.g. Google Ads" value="' + esc(F.name) + '">' +
      '<span class="fl">Category</span>' + catSeg(F.cat, true) +
      (F.cat === 'both'
        ? '<p class="hint">Creates ' + esc(F.name.trim() || 'this service') + ' in both Scale and Reach. Add lists and salespeople to each one afterwards.</p>'
        : '<span class="fl">' + esc(catName(F.cat)) + ' data</span>' + pickRows(listPick(F.cat), F.lists, 'lists') +
          '<span class="fl">' + esc(catName(F.cat)) + ' salespeople</span>' + pickRows(salesPick(F.cat), F.members, 'members')) +
      foot('Create service', 'ws');
  } else if (k === 'list') {
    const cat = singleCat(F.cat);
    h =
      mh('Import data') + '<div class="mb"><label class="drop" style="margin-top:6px"><input id="f-file" type="file" accept=".csv,.xlsx,.zip,text/csv,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><b>' + (F.fileName ? esc(F.fileName) : 'Choose a CSV, Excel or zip file') + '</b>' + (F.fileName ? 'Choose a different file' : 'A zip of CSV files, one per state, becomes one list. Phones, emails and areas are cleaned on import.') + '</label>' +
      '<label class="fl" for="f-name">Name</label><input class="inp" id="f-name" type="text" maxlength="80" placeholder="e.g. Salons, Bengaluru" value="' + esc(F.name) + '">' +
      '<span class="fl">Category</span>' + catSeg(F.cat) +
      '<span class="fl">Add to ' + esc(catName(cat)) + ' services</span>' + pickRows(wsPick(cat), F.wss, 'wss') + foot('Import', 'list');
  } else if (k === 'person') {
    const cat = singleCat(F.cat);
    const sa = F.role === 'superadmin';
    const roles: [Role, string][] = [['sales', 'Sales'], ['manager', 'Manager'], ['superadmin', 'Superadmin']];
    h =
      mh('Invite member') + '<div class="mb"><label class="fl" for="f-name" style="margin-top:6px">Name</label><input class="inp" id="f-name" type="text" maxlength="80" placeholder="Full name" value="' + esc(F.name) + '">' +
      '<label class="fl" for="f-email">Email</label><input class="inp" id="f-email" type="email" maxlength="200" placeholder="name@company.com" value="' + esc(F.email) + '">' +
      '<span class="fl">Role</span><div class="seg">' + roles.map((r) => '<button type="button" data-rl="' + r[0] + '" aria-pressed="' + (F.role === r[0]) + '">' + r[1] + '</button>').join('') + '</div>' +
      (sa
        ? '<p class="hint">Superadmins can see both categories and every workspace.</p>'
        : F.role === 'manager'
          ? '<span class="fl">Category</span>' + catSeg(F.cat, true) + '<p class="hint">Managers can look at the team and every lead in their category, but cannot change anything.</p>'
          : '<span class="fl">Category</span>' + catSeg(F.cat) + '<span class="fl">' + esc(catName(cat)) + ' services</span>' + pickRows(wsPick(cat), F.wss, 'wss')) +
      foot('Create invite link', 'person');
  } else if (k === 'category') {
    const sales = F.role === 'sales';
    const to = singleCat(F.cat);
    h =
      mh('Change category for ' + esc(F.name)) + '<div class="mb"><span class="fl" style="margin-top:6px">Category</span>' + catSeg(F.cat, !sales) +
      (sales
        ? '<span class="fl">' + esc(catName(to)) + ' services</span>' + pickRows(wsPick(to), F.wss, 'wss') + '<p class="hint">Their current services are removed when the category changes. They can only be moved while they own no leads.</p>'
        : '<p class="hint">Scale, Reach or both: what this manager can look at.</p>') +
      foot('Save', 'category');
  } else if (k === 'rename') {
    h = mh('Edit name') + '<div class="mb"><label class="fl" for="f-name" style="margin-top:6px">Name</label><input class="inp" id="f-name" type="text" maxlength="80" value="' + esc(F.name) + '"><p class="hint">This is how they appear to the team and in reports.</p>' + foot('Save', 'rename');
  } else if (k === 'editpeople') {
    const cat = singleCat(F.cat);
    h = mh('Services for ' + esc(F.name)) + '<div class="mb"><p class="hint" style="margin-top:0">' + esc(catName(cat)) + ' services only.</p>' + pickRows(wsPick(cat), F.wss, 'wss') + foot('Save', 'editpeople');
  } else if (k === 'handover') {
    h = handoverHtml(F);
  } else if (k === 'clients') {
    const p = person(F.id);
    const clients = p ? p.coupons.clients : [];
    h =
      mh('Paying clients: ' + esc(F.name)) +
      '<div class="mb">' + (p && p.coupons.codes.length ? '' : '<p class="hint" style="margin-top:0">No coupon yet.</p>') + couponListHtml() + clientCards(clients, esc) + '</div><div class="df"><button class="btn dark" data-close>Done</button></div>';
  } else if (k === 'coupon') {
    const sellers = data().people.filter((p) => p.role === 'sales' && p.active && !p.invited);
    const c = F.coupon;
    h =
      mh('New coupon') +
      '<div class="mb"><span class="fl" style="margin-top:6px">Give it to</span>' + ddHtml('user', F.userId, sellers.map((p): [string, string] => [p.id, p.name]), c.dd === 'user', 'Choose a salesperson') +
      '<label class="fl" for="cp-code">Coupon code</label><input class="inp" id="cp-code" type="text" maxlength="32" placeholder="PRIYA10" autocapitalize="characters" value="' + esc(c.code) + '">' +
      '<div class="cp-row"><div><span class="fl">Discount</span>' + ddHtml('kind', c.kind, [['percent', 'Percent off'], ['amount', 'Amount off (INR)']], c.dd === 'kind', 'Percent off') + '</div>' +
      '<div><label class="fl" for="cp-value">Value</label><input class="inp" id="cp-value" type="text" inputmode="decimal" placeholder="' + (c.kind === 'percent' ? '10' : '500') + '" value="' + esc(c.value) + '"></div></div>' +
      '<div class="cp-row"><div><label class="fl" for="cp-months">For how many months</label><input class="inp" id="cp-months" type="text" inputmode="numeric" placeholder="Optional" value="' + esc(c.months) + '"></div>' +
      '<div><label class="fl" for="cp-max">Max uses</label><input class="inp" id="cp-max" type="text" inputmode="numeric" placeholder="Optional" value="' + esc(c.max) + '"></div></div>' +
      '<span class="fl">Expires on</span><div class="dp-row"><button type="button" class="inp dp-btn" data-cp-cal aria-expanded="' + c.calOpen + '">' + (c.expiry ? esc(expiryLabel(c.expiry)) : 'No expiry') + '</button>' + (c.expiry ? '<button type="button" class="btn sm" data-cp-clear>Clear</button>' : '') + '</div>' + (c.calOpen ? calHtml(c) : '') +
      '<label class="fl" for="cp-note">Note for the salesperson</label><textarea class="inp nf-body" id="cp-note" maxlength="500" rows="3" placeholder="Optional. For example: Share this with salon leads. Offer ends 31 Dec.">' + esc(c.note) + '</textarea>' +
      '<p class="hint">Created in BrandBasket and credited to the salesperson. Their dashboard counts each client who pays with it.</p>' +
      foot('Create coupon', 'coupon');
  } else if (k === 'link') {
    h =
      mh(esc(F.title)) + '<div class="mb"><p style="margin:6px 0 10px">' + esc(F.body) + '</p><input class="inp" id="invite-link" type="text" readonly value="' + esc(F.link) + '" onclick="this.select()" aria-label="Invite link"><p class="hint">It works once and expires in 7 days. Send it only to ' + esc(F.name) + '. A new link replaces this one.</p></div><div class="df"><button class="btn" data-copy-link>Copy link</button>' + (F.canEmail ? '<button class="btn" data-send-link' + (F.sent || F.busy ? ' disabled' : '') + '>' + (F.sent ? 'Email sent' : F.busy ? 'Sending' : 'Send email') + '</button>' : '') + '<button class="btn dark" data-close>Done</button></div>';
  }
  el('modal').innerHTML = h;
}

/* ---------- owner menu ---------- */
function closeMenu(): void {
  const m = document.querySelector('.menu');
  if (m) m.remove();
}
function openMenu(btn: HTMLElement, leadId: string, wsId: string): void {
  closeMenu();
  const row = S.leads.res?.leads.find((l) => l.id === leadId);
  const w = ws(wsId);
  if (!row || !w) return;
  const o = row.owners[w.key];
  const cur = o && o.id;
  const people = data().people.filter((p) => p.role === 'sales' && p.active && p.workspaceIds.indexOf(wsId) > -1);
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML =
    '<div class="t">' + esc(catName(w.category)) + ', ' + esc(w.name) + ' owner</div>' +
    (people.length
      ? people.map((p) => '<button data-set="' + esc(leadId) + '|' + esc(wsId) + '|' + esc(p.id) + '">' + av(p) + esc(p.name) + (cur === p.id ? '<span class="ck">&#10003;</span>' : '') + '</button>').join('')
      : '<div class="t">No active salespeople in this workspace.</div>') +
    '<button data-set="' + esc(leadId) + '|' + esc(wsId) + '|" style="color:var(--muted)">Release to unassigned' + (!cur ? '<span class="ck">&#10003;</span>' : '') + '</button>';
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  const mw = m.offsetWidth;
  const mh2 = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8)) + 'px';
  m.style.top = (r.bottom + mh2 + 12 > window.innerHeight ? Math.max(8, r.top - mh2 - 4) : r.bottom + 4) + 'px';
}

/* ---------- actions ---------- */
function toggle(arr: string[], v: string): void {
  const i = arr.indexOf(v);
  if (i > -1) arr.splice(i, 1);
  else arr.push(v);
}

/** What to do once a dialog's request succeeds: a toast, the page to land on, and an optional follow-up. */
interface SaveOutcome {
  msg?: string;
  view: View;
  after?: () => void;
}
type SaveKind = 'ws' | 'list' | 'person' | 'editpeople' | 'rename' | 'category' | 'coupon';
function isSaveKind(v: string | undefined): v is SaveKind {
  return v === 'ws' || v === 'list' || v === 'person' || v === 'editpeople' || v === 'rename' || v === 'category' || v === 'coupon';
}

function save(kind: SaveKind): void {
  syncFields();
  const F = S.form.m;
  if (!F) return;
  F.error = '';
  let req: Promise<SaveOutcome>;
  if (kind === 'ws') {
    if (F.name.trim().length < 2) {
      F.error = 'Give the service a name.';
      return paintModal();
    }
    const body: WorkspaceCreateBody = { name: F.name.trim(), category: F.cat, listIds: F.lists, memberIds: F.members };
    req = api<unknown>('POST', '/api/admin/workspaces', body).then(() => ({
      msg: F.name.trim() + ' service created in ' + (F.cat === 'both' ? 'Scale and Reach' : catName(F.cat)),
      view: 'workspaces',
    }));
  } else if (kind === 'list') {
    if (!F.csv && !F.xlsx && !F.zip) {
      F.error = 'Choose a CSV, Excel or zip file.';
      return paintModal();
    }
    if (F.name.trim().length < 2) {
      F.error = 'Give the list a name.';
      return paintModal();
    }
    const body: ListCreateBody = { name: F.name.trim(), category: singleCat(F.cat), fileName: F.fileName || 'import.csv', csv: F.csv, ...(F.xlsx ? { xlsx: F.xlsx } : {}), ...(F.zip ? { zip: F.zip } : {}), workspaceIds: F.wss };
    req = api<ListImportResult>('POST', '/api/admin/lists', body).then((r) => ({
      msg: 'Imported ' + r.added + ' stores' + (r.files ? ' from ' + r.files + ' files' : '') + (r.duplicates ? ' (' + r.duplicates + ' already existed)' : ''),
      view: 'lists',
    }));
  } else if (kind === 'person') {
    if (F.name.trim().length < 2) {
      F.error = 'Enter the full name.';
      return paintModal();
    }
    if (!/^\S+@\S+\.\S+$/.test(F.email.trim())) {
      F.error = 'Enter a valid email address.';
      return paintModal();
    }
    const body: UserCreateBody = { name: F.name.trim(), email: F.email.trim(), role: F.role, workspaceIds: F.role === 'sales' ? F.wss : [] };
    if (F.role === 'sales') body.category = singleCat(F.cat);
    else if (F.role === 'manager' && F.cat !== 'both') body.category = F.cat;
    req = api<UserCreateResult>('POST', '/api/admin/users', body).then((r) => ({
      after: () => {
        openModal('link', {
          title: 'Invite link for ' + body.name,
          body: inviteBody(body.name, body.email, r.canEmail, false),
          link: r.inviteUrl,
          name: body.name,
          userId: r.id,
          email: body.email,
          canEmail: r.canEmail,
        });
      },
      view: 'team',
    }));
  } else if (kind === 'category') {
    const cur = person(F.id);
    if (!cur) return;
    if ((cur.category ?? 'both') === F.cat) {
      F.error = 'They are already in that category.';
      return paintModal();
    }
    const body: { category: FormCat; workspaceIds?: string[] } = { category: F.cat };
    if (F.role === 'sales') body.workspaceIds = F.wss;
    req = api<unknown>('PATCH', '/api/admin/users/' + F.id, body).then(() => ({
      msg: F.name + ' moved to ' + (F.cat === 'both' ? 'Scale and Reach' : catName(F.cat)),
      view: 'team',
    }));
  } else if (kind === 'rename') {
    if (F.name.trim().length < 2) {
      F.error = 'Enter the full name.';
      return paintModal();
    }
    req = api<unknown>('PATCH', '/api/admin/users/' + F.id, { name: F.name.trim() }).then(() => ({ msg: 'Name updated', view: 'team' }));
  } else if (kind === 'coupon') {
    const c = F.coupon;
    const code = c.code.trim().toUpperCase();
    const value = Number(c.value);
    const whole = (v: string): number | undefined => (v.trim() ? Number(v) : undefined);
    if (!F.userId) {
      F.error = 'Choose a salesperson.';
      return paintModal();
    }
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      F.error = 'Use 3 to 32 letters, numbers, dashes or underscores for the code.';
      return paintModal();
    }
    if (!(value > 0) || (c.kind === 'percent' && value > 100)) {
      F.error = c.kind === 'percent' ? 'Enter a percentage between 1 and 100.' : 'Enter an amount greater than zero.';
      return paintModal();
    }
    const months = whole(c.months);
    const max = whole(c.max);
    if ((months !== undefined && !Number.isInteger(months)) || (max !== undefined && !Number.isInteger(max))) {
      F.error = 'Months and max uses must be whole numbers.';
      return paintModal();
    }
    const body: CouponCreateBody = { code, userId: F.userId, currency: 'INR', discountKind: c.kind, discountValue: value };
    if (months !== undefined) body.discountMonths = months;
    if (max !== undefined) body.maxRedemptions = max;
    if (c.expiry) body.expiresAt = c.expiry;
    if (c.note.trim()) body.note = c.note.trim();
    req = api<unknown>('POST', '/api/admin/coupons', body).then(() => ({ msg: 'Coupon ' + code + ' created', view: 'team' }));
  } else {
    req = api<unknown>('PATCH', '/api/admin/users/' + F.id, { workspaceIds: F.wss }).then(() => ({ msg: 'Workspaces updated', view: 'team' }));
  }
  F.busy = true;
  paintModal();
  req
    .then((res) => {
      S.form.m = null;
      el('modal').hidden = true;
      el('scrim').hidden = true;
      return reload(() => {
        S.view = res.view;
      }).then(() => {
        if (res.msg) toast(res.msg);
        if (res.view === 'leads') loadLeads();
        if (res.after) res.after();
      });
    })
    .catch((e: unknown) => {
      F.busy = false;
      F.error = messageOf(e, 'Something went wrong.');
      paintModal();
    });
}

type PickKey = 'lists' | 'members' | 'wss';
function pickKey(v: string | undefined): PickKey | null {
  if (v === 'lists' || v === 'members' || v === 'wss') return v;
  return v === 'pwss' ? 'wss' : null;
}

document.addEventListener('click', (e) => {
  const t = e.target;
  if (!(t instanceof Element)) return;
  const hit = (selector: string): HTMLElement | null => t.closest<HTMLElement>(selector);
  let c: HTMLElement | null;
  if ((c = hit('[data-lf]'))) {
    const id = c.dataset['lf'] === 'main' ? 'main' : 'owner';
    openFilter(S.leads.dd === id ? '' : id);
    return;
  }
  if ((c = hit('[data-lf-pick]'))) {
    const id = c.dataset['lfPick'] === 'main' ? 'main' : 'owner';
    S.leads[id] = c.dataset['v'] ?? '';
    S.leads.page = 1;
    openFilter('');
    document.querySelector<HTMLElement>('[data-lf="' + id + '"]')?.focus();
    loadLeads();
    return;
  }
  // A click anywhere else puts an open filter away, then does what it was going to do.
  if (S.leads.dd && !hit('.lsel')) openFilter('');
  if (hit('[data-signout]')) {
    const back = (): void => {
      window.location.href = '/login';
    };
    api<unknown>('POST', '/api/auth/logout').then(back).catch(back);
    return;
  }
  if ((c = hit('[data-view]'))) {
    const v = c.dataset['view'];
    if (isView(v)) goto(v);
    return;
  }
  if ((c = hit('[data-cat]'))) {
    const next = c.dataset['cat'];
    if (!isCategoryFilter(next)) return;
    S.cat = next;
    closeAll();
    S.leads.dd = '';
    S.leads.res = null;
    S.leads.page = 1;
    render();
    if (S.view === 'leads') {
      loadLeads();
      loadMains();
      loadOwners();
    }
    return;
  }
  if ((c = hit('[data-own]'))) {
    e.stopPropagation();
    const p = (c.dataset['own'] ?? '').split('|');
    openMenu(c, p[0], p[1]);
    return;
  }
  if ((c = hit('[data-set]'))) {
    const q = (c.dataset['set'] ?? '').split('|');
    closeMenu();
    api<unknown>('PUT', '/api/admin/leads/' + encodeURIComponent(q[0]) + '/owners/' + encodeURIComponent(q[1]), { ownerId: q[2] || null })
      .then(() => {
        const owner = q[2] ? person(q[2]) : undefined;
        toast(q[2] ? 'Reassigned to ' + (owner ? owner.name : '') : 'Released to unassigned');
        loadLeads(false);
        loadOwners();
        void reload();
      })
      .catch(fail);
    return;
  }
  if (!hit('.menu')) closeMenu();
  if ((c = hit('[data-ws]'))) {
    S.form.drawer = null;
    openDrawer(c.dataset['ws'] ?? '');
    return;
  }
  if ((c = hit('[data-ltoggle]'))) {
    const lid = c.dataset['ltoggle'] ?? '';
    const lst = data().lists.find((x) => x.id === lid);
    api<unknown>('PATCH', '/api/admin/lists/' + encodeURIComponent(lid), { active: !!(lst && lst.archived) })
      .then(() => {
        toast(lst && lst.archived ? 'List activated' : 'List deactivated');
        return reload();
      })
      .catch((err: unknown) => {
        toast(messageOf(err, ''));
      });
    return;
  }
  if ((c = hit('[data-lask]'))) {
    S.listConfirm = c.dataset['lask'] ?? null;
    render();
    return;
  }
  if (hit('[data-lcancel]')) {
    S.listConfirm = null;
    render();
    return;
  }
  if ((c = hit('[data-ldel]'))) {
    api<unknown>('DELETE', '/api/admin/lists/' + encodeURIComponent(c.dataset['ldel'] ?? '') + (c.dataset['release'] === '1' ? '?releaseAll=1' : ''))
      .then(() => {
        S.listConfirm = null;
        toast('Data removed');
        return reload();
      })
      .catch((err: unknown) => {
        S.listConfirm = null;
        toast(messageOf(err, ''));
        render();
      });
    return;
  }
  if ((c = hit('[data-na]'))) {
    const a = c.dataset['na'];
    if (a === 'both' || a === 'scale' || a === 'reach') S.notify.audience = a;
    render();
    return;
  }
  if (hit('[data-nsend]')) {
    const N = S.notify;
    N.error = '';
    if (!N.subject.trim()) N.error = 'Write a subject.';
    else if (!N.body.trim()) N.error = 'Write the message.';
    if (N.error) {
      render();
      return;
    }
    N.busy = true;
    render();
    api<unknown>('POST', '/api/admin/announcements', { audience: N.audience, subject: N.subject, body: N.body })
      .then(() => {
        N.busy = false;
        N.subject = '';
        N.body = '';
        toast('Sent to ' + audienceName(N.audience));
        return reload();
      })
      .catch((err: unknown) => {
        N.busy = false;
        N.error = messageOf(err, 'Could not send it. Try again.');
        render();
      });
    return;
  }
  if ((c = hit('[data-nask]'))) {
    S.notify.confirm = c.dataset['nask'] ?? null;
    render();
    return;
  }
  if (hit('[data-nkeep]')) {
    S.notify.confirm = null;
    render();
    return;
  }
  if ((c = hit('[data-ndel]'))) {
    api<unknown>('DELETE', '/api/admin/announcements/' + encodeURIComponent(c.dataset['ndel'] ?? ''))
      .then(() => {
        S.notify.confirm = null;
        toast('Notification removed');
        return reload();
      })
      .catch((err: unknown) => {
        S.notify.confirm = null;
        toast(messageOf(err, ''));
        render();
      });
    return;
  }
  if ((c = hit('[data-new]'))) {
    const kind = c.dataset['new'];
    if (kind === 'ws' || kind === 'list' || kind === 'person') openModal(kind);
    else if (kind === 'coupon') openModal('coupon');
    return;
  }
  if (S.modal === 'handover' && S.form.m) {
    const F = S.form.m;
    if ((c = hit('[data-ho-mode]'))) {
      F.hand.mode = c.dataset['hoMode'] === 'release' ? 'release' : 'reassign';
      F.hand.dd = false;
      F.error = '';
      paintModal();
      return;
    }
    if ((c = hit('[data-dd]')) && c.dataset['dd'] === 'hoTo') {
      F.hand.dd = !F.hand.dd;
      paintModal();
      // the dialog scrolls, so bring the opened list into view
      if (F.hand.dd) document.querySelector('.dd-list')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if ((c = hit('[data-dd-pick]')) && c.dataset['ddPick'] === 'hoTo') {
      F.hand.to = c.dataset['v'] ?? '';
      F.hand.dd = false;
      paintModal();
      return;
    }
    if (hit('[data-ho-go]')) {
      runHandover(F);
      return;
    }
  }
  if (S.modal === 'coupon' && S.form.m) {
    const F = S.form.m;
    let hitCal = true;
    if ((c = hit('[data-dd]'))) {
      syncFields();
      const id = c.dataset['dd'];
      F.coupon.dd = (id === 'user' || id === 'kind') && F.coupon.dd !== id ? id : '';
    } else if ((c = hit('[data-dd-pick]'))) {
      syncFields();
      const value = c.dataset['v'] ?? '';
      if (c.dataset['ddPick'] === 'user') F.userId = value;
      else if (value === 'percent' || value === 'amount') F.coupon.kind = value;
      F.coupon.dd = '';
    } else if (hit('[data-cp-cal]')) {
      syncFields();
      F.coupon.calOpen = !F.coupon.calOpen;
    } else if ((c = hit('[data-cp-nav]'))) {
      syncFields();
      const to = new Date(F.coupon.calY, F.coupon.calM + Number(c.dataset['cpNav']), 1);
      F.coupon.calY = to.getFullYear();
      F.coupon.calM = to.getMonth();
    } else if ((c = hit('[data-cp-day]'))) {
      syncFields();
      F.coupon.expiry = c.dataset['cpDay'] ?? '';
      F.coupon.calOpen = false;
    } else if (hit('[data-cp-clear]')) {
      syncFields();
      F.coupon.expiry = '';
      F.coupon.calOpen = false;
    } else {
      hitCal = false;
    }
    if (hitCal) {
      paintModal();
      return;
    }
  }
  if ((c = hit('[data-cp-note]'))) {
    const id = c.dataset['cpNote'] ?? '';
    noteEditing = id;
    noteDraft = couponRows.find((r) => r.id === id)?.note ?? '';
    noteError = '';
    paintModal();
    const box = document.getElementById('cp-note-edit');
    if (box instanceof HTMLTextAreaElement) box.focus();
    return;
  }
  if (hit('[data-cp-note-cancel]')) {
    noteEditing = '';
    noteError = '';
    paintModal();
    return;
  }
  if ((c = hit('[data-cp-note-save]'))) {
    const id = c.dataset['cpNoteSave'] ?? '';
    const box = document.getElementById('cp-note-edit');
    const text = (box instanceof HTMLTextAreaElement ? box.value : noteDraft).trim();
    noteDraft = text;
    noteBusy = true;
    noteError = '';
    paintModal();
    api<unknown>('PATCH', '/api/admin/coupons/' + encodeURIComponent(id), { note: text })
      .then(() => {
        noteBusy = false;
        const row = couponRows.find((r) => r.id === id);
        if (row) row.note = text;
        noteEditing = '';
        toast(text ? 'Note saved' : 'Note cleared');
        paintModal();
      })
      .catch((err: unknown) => {
        noteBusy = false;
        noteError = messageOf(err, 'The note could not be saved.');
        paintModal();
      });
    return;
  }
  if ((c = hit('[data-cp-rm]'))) {
    couponConfirm = c.dataset['cpRm'] ?? '';
    paintModal();
    return;
  }
  if (hit('[data-cp-keep]')) {
    couponConfirm = '';
    paintModal();
    return;
  }
  if ((c = hit('[data-cp-rm-yes]'))) {
    const id = c.dataset['cpRmYes'] ?? '';
    const gone = couponRows.find((r) => r.id === id);
    api<unknown>('DELETE', '/api/admin/coupons/' + encodeURIComponent(id))
      .then(() => {
        couponRows = couponRows.filter((r) => r.id !== id);
        couponConfirm = '';
        toast((gone ? 'Coupon ' + gone.code : 'Coupon') + ' removed');
        return reload(paintModal);
      })
      .catch((err: unknown) => {
        couponConfirm = '';
        toast(messageOf(err, 'The coupon could not be removed.'));
        paintModal();
      });
    return;
  }
  if ((c = hit('[data-clients]'))) {
    openModal('clients', c.dataset['clients'] ?? '');
    return;
  }
  if ((c = hit('[data-chcat]'))) {
    openModal('category', c.dataset['chcat'] ?? '');
    return;
  }
  if ((c = hit('[data-rename]'))) {
    openModal('rename', c.dataset['rename'] ?? '');
    return;
  }
  if ((c = hit('[data-editpeople]'))) {
    openModal('editpeople', c.dataset['editpeople'] ?? '');
    return;
  }
  if (hit('[data-close]') || (t instanceof HTMLElement && t.id === 'scrim')) {
    closeAll();
    S.modal = null;
    return;
  }
  if ((c = hit('[data-fc]'))) {
    syncFields();
    const F = S.form.m;
    const next = c.dataset['fc'];
    if (!F || !isFormCat(next)) return;
    if (F.cat !== next) {
      F.cat = next;
      F.lists = [];
      F.members = [];
      F.wss = [];
    }
    paintModal();
    return;
  }
  if ((c = hit('[data-rl]'))) {
    syncFields();
    const role = c.dataset['rl'];
    if (S.form.m && isRole(role)) S.form.m.role = role;
    paintModal();
    return;
  }
  if ((c = hit('[data-pk]'))) {
    const k = (c.dataset['pk'] ?? '').split('|');
    if (k[0] === 'dlists' || k[0] === 'dmembers') {
      const d = S.form.drawer;
      if (!d) return;
      toggle(k[0] === 'dlists' ? d.lists : d.members, k[1]);
      d.error = '';
      openDrawer(d.id);
      return;
    }
    syncFields();
    const Fm = S.form.m;
    const key = pickKey(k[0]);
    if (!Fm || !key) return;
    if (k[1] === '*') {
      const ids = (k[0] === 'wss' ? wsPick(singleCat(Fm.cat)) : k[0] === 'members' ? salesPick(singleCat(Fm.cat)) : data().lists.filter((l) => l.category === Fm.cat)).map((it) => it.id);
      const cur = Fm[key];
      Fm[key] = ids.every((id) => cur.indexOf(id) > -1) ? [] : ids.slice();
      paintModal();
      return;
    }
    toggle(Fm[key], k[1]);
    paintModal();
    return;
  }
  if ((c = hit('[data-save]'))) {
    const kind = c.dataset['save'];
    if (isSaveKind(kind)) save(kind);
    return;
  }
  if (hit('[data-save-ws]')) {
    const dd = S.form.drawer;
    if (!dd) return;
    api<unknown>('PUT', '/api/admin/workspaces/' + encodeURIComponent(dd.id), { listIds: dd.lists, memberIds: dd.members })
      .then(() => {
        toast('Service updated');
        closeAll();
        return reload();
      })
      .catch((err: unknown) => {
        dd.error = messageOf(err, '');
        openDrawer(dd.id);
      });
    return;
  }
  if (hit('[data-remove-ws]')) {
    const d = S.form.drawer;
    if (!d) return;
    d.confirm = true;
    openDrawer(d.id);
    return;
  }
  if (hit('[data-cancel-remove]')) {
    const d = S.form.drawer;
    if (!d) return;
    d.confirm = false;
    openDrawer(d.id);
    return;
  }
  if (hit('[data-confirm-remove]')) {
    const rd: DrawerForm | null = S.form.drawer;
    if (!rd) return;
    api<unknown>('DELETE', '/api/admin/workspaces/' + encodeURIComponent(rd.id))
      .then(() => {
        toast('Service removed');
        closeAll();
        return reload();
      })
      .catch((err: unknown) => {
        rd.confirm = false;
        rd.error = messageOf(err, '');
        openDrawer(rd.id);
      });
    return;
  }
  if ((c = hit('[data-uask]'))) {
    const asked = person(c.dataset['uask'] ?? '');
    // Someone who owns leads needs a choice about them first; anyone else gets the quick confirmation.
    if (asked && asked.owned > 0) {
      openHandover(asked.id, 'delete');
      return;
    }
    S.userConfirm = c.dataset['uask'] ?? null;
    render();
    return;
  }
  if (hit('[data-ucancel]')) {
    S.userConfirm = null;
    render();
    return;
  }
  if ((c = hit('[data-udel]'))) {
    const gone = person(c.dataset['udel'] ?? '');
    if (!gone) return;
    api<unknown>('DELETE', '/api/admin/users/' + encodeURIComponent(gone.id))
      .then(() => {
        S.userConfirm = null;
        toast(gone.name + ' deleted');
        return reload();
      })
      .catch((err: unknown) => {
        S.userConfirm = null;
        toast(messageOf(err, ''));
        render();
      });
    return;
  }
  if ((c = hit('[data-toggle]'))) {
    const u = person(c.dataset['toggle'] ?? '');
    if (!u) return;
    if (u.active && u.owned > 0) {
      openHandover(u.id, 'deactivate');
      return;
    }
    api<unknown>('PATCH', '/api/admin/users/' + encodeURIComponent(u.id), { active: !u.active })
      .then(() => {
        toast(u.name + (u.active ? ' deactivated' : ' reactivated'));
        return reload();
      })
      .catch(fail);
    return;
  }
  if ((c = hit('[data-reset]'))) {
    const rp = person(c.dataset['reset'] ?? '');
    if (!rp) return;
    api<InviteResult>('POST', '/api/admin/users/' + encodeURIComponent(rp.id) + '/invite')
      .then((r) => {
        openModal('link', {
          title: (r.reset ? 'Password reset link for ' : 'Invite link for ') + rp.name,
          body: inviteBody(rp.name, rp.email, r.canEmail, r.reset),
          link: r.inviteUrl,
          name: rp.name,
          userId: rp.id,
          email: rp.email,
          canEmail: r.canEmail,
        });
      })
      .catch(fail);
    return;
  }
  if ((c = hit('[data-save-targets]'))) {
    const cat = c.dataset['saveTargets'];
    if (!isCategory(cat)) return;
    const g = (m: Metric): number => parseInt(el<HTMLInputElement>('t-' + cat + '-' + m).value, 10);
    const body: TargetsBody = { category: cat, contacted: g('contacted'), won: g('won') };
    if ([body.contacted, body.won].some((n) => !(n >= 0))) {
      toast('Targets must be whole numbers, zero or more.');
      return;
    }
    api<unknown>('PUT', '/api/admin/targets', body)
      .then(() => {
        const targets = data().targets;
        targets[cat] = { contacted: body.contacted, meetings: targets[cat]?.meetings || 0, won: body.won };
        toast(catName(cat) + ' targets saved');
      })
      .catch(fail);
    return;
  }
  if ((c = hit('[data-rmonth]'))) {
    const d = parseInt(c.dataset['rmonth'] ?? '0', 10);
    let m = S.report.m + d;
    let y = S.report.y;
    if (m < 0) {
      m = 11;
      y--;
    } else if (m > 11) {
      m = 0;
      y++;
    }
    if (y > NOW.getFullYear() || (y === NOW.getFullYear() && m > NOW.getMonth())) return;
    S.report.m = m;
    S.report.y = y;
    render();
    return;
  }
  if ((c = hit('[data-lhas]'))) {
    const k = c.dataset['lhas'];
    if (k !== 'phone' && k !== 'email' && k !== 'website') return;
    const i = S.leads.has.indexOf(k);
    if (i > -1) S.leads.has.splice(i, 1);
    else S.leads.has.push(k);
    S.leads.page = 1;
    render();
    loadLeads();
    return;
  }
  if ((c = hit('[data-lpage]'))) {
    S.leads.page += parseInt(c.dataset['lpage'] ?? '0', 10);
    loadLeads();
    return;
  }
  if (hit('[data-send-link]')) {
    const F = S.form.m;
    if (!F || F.busy || F.sent) return;
    const token = F.link.split('/').pop() ?? '';
    F.busy = true;
    F.error = '';
    paintModal();
    api<{ ok: boolean; sentTo: string }>('POST', '/api/admin/users/' + encodeURIComponent(F.userId) + '/invite/email', { token })
      .then((r) => {
        F.busy = false;
        F.sent = true;
        paintModal();
        toast('Email sent to ' + r.sentTo);
      })
      .catch((err: unknown) => {
        F.busy = false;
        paintModal();
        toast(messageOf(err, 'We could not send the email.'));
      });
    return;
  }
  if (hit('[data-copy-link]')) {
    const txt = S.form.m?.link ?? '';
    const fld = document.getElementById('invite-link');
    if (fld instanceof HTMLInputElement) fld.select();
    const manual = (): void => toast('Select the link and copy it');
    try {
      navigator.clipboard.writeText(txt).then(() => toast('Link copied'), manual);
    } catch {
      manual();
    }
  }
});

document.addEventListener('change', (e) => {
  const input = e.target;
  if (!(input instanceof HTMLInputElement) || input.id !== 'f-file') return;
  const file = input.files && input.files[0];
  if (!file) return;
  const form = S.form.m;
  if (!form) return;
  const isXlsx = /\.xlsx$/i.test(file.name);
  const isZip = /\.zip$/i.test(file.name);
  const binary = isXlsx || isZip;
  // A workbook or zip travels as text (base64, a third bigger), so it has less room than a plain CSV.
  const limit = binary ? 17 : 20;
  if (file.size > limit * 1024 * 1024) {
    form.error = 'That file is over ' + limit + ' MB.' + (isZip ? ' Split it into two zips.' : '');
    return paintModal();
  }
  if (!binary && !/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
    form.error = 'Choose a .csv, .xlsx or .zip file.';
    return paintModal();
  }
  const reader = new FileReader();
  reader.onload = () => {
    syncFields();
    const F = S.form.m;
    if (!F) return;
    const result = String(reader.result);
    const payload = binary ? result.slice(result.indexOf(',') + 1) : '';
    F.csv = binary ? '' : result;
    F.xlsx = isXlsx ? payload : '';
    F.zip = isZip ? payload : '';
    F.fileName = file.name;
    F.error = '';
    if (!F.name.trim()) F.name = file.name.replace(/\.(csv|xlsx|zip)$/i, '').replace(/[_-]+/g, ' ').trim();
    paintModal();
  };
  reader.onerror = () => {
    const F = S.form.m;
    if (!F) return;
    F.error = 'That file could not be read.';
    paintModal();
  };
  if (binary) reader.readAsDataURL(file);
  else reader.readAsText(file);
});

let searchTimer: number | undefined;
document.addEventListener('input', (e) => {
  const field = e.target;
  if (field instanceof HTMLInputElement && field.id === 'n-subject') S.notify.subject = field.value;
  if (field instanceof HTMLTextAreaElement && field.id === 'n-body') S.notify.body = field.value;
  if (field instanceof HTMLTextAreaElement && field.id === 'cp-note-edit') noteDraft = field.value;
  const input = e.target;
  if (input instanceof HTMLInputElement && input.id === 'lq') {
    S.leads.q = input.value;
    S.leads.page = 1;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      loadLeads(true);
    }, 250);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAll();
    S.modal = null;
  }
});

const embedded = takeEmbedded<Bootstrap>();
if (embedded) {
  D = embedded;
  render();
} else {
  void reload();
}
