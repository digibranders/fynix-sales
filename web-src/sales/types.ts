/** Shapes of the data the sales page sends and receives (see src/routes/sales.ts and src/domain.ts). */
import type { PayingClient } from '../admin/types.js';

export interface Me {
  id: string;
  name: string;
  ini: string;
  email: string;
  category: string;
}

export interface Workspace {
  id: string;
  key: string;
  name: string;
  icon: string;
  color: string;
}

export interface HistoryEntry {
  s: string;
  t: number;
}

export interface ClaimComment {
  id: number;
  by: string;
  at: number;
  text: string;
  stage: string;
  edited: boolean;
}

/** One person's claim on a lead in one service. `next` is a YYYY-MM-DD key, or '' when there is none. */
export interface Claim {
  id: string;
  owner: string;
  status: string;
  history: HistoryEntry[];
  next: string;
  last: number;
  comments: ClaimComment[];
  /** When Call was tapped, oldest first. */
  calls?: number[];
  verified?: number;
  verifiedAt?: number | null;
  verifiedBy?: string | null;
  verificationNote?: string | null;
}

/** A lead as the server sends it. */
export interface ServerLead {
  /** The state the lead is in, worked out by the server; empty when unknown. */
  st: string;
  id: string;
  pid: string;
  name: string;
  cat: string;
  area: string;
  city: string;
  addr: string;
  phone: string;
  web: string;
  email: string[];
  wa: string;
  hrs: string[] | string;
  company: string;
  title: string;
  personalNumber: string;
  keywords: string;
  linkedin: string;
  country: string;
  state: string;
  social: string[];
  open: string[];
  work: Record<string, Claim>;
}

/** A lead after the page has matched its category to an industry group (-1 when there is no match). */
export interface Lead extends ServerLead {
  grp: number;
  /** The state the lead is in, or an empty string when it is not known. */
  st: string;
}

export interface Notice {
  id: string;
  kind: string;
  title: string;
  sub: string;
  svc: string;
  tab: string;
  at: number;
}

/** A message a superadmin wrote for this person's category. */
export interface Message {
  id: string;
  subject: string;
  body: string;
  at: number;
}

/** A coupon code made for this salesperson, with the clients who paid using it. */
export interface OwnCoupon {
  code: string;
  currency: string;
  discountKind: 'percent' | 'amount';
  discountValue: string;
  discountMonths: number | null;
  expiresAt: string | null;
  maxRedemptions: number | null;
  note: string;
  createdAt: number;
  clients: PayingClient[];
}

/** GET /api/sales/leads: one page of a service's open leads. */
export interface OpenPage {
  /** Everything open in the service. */
  open: number;
  /** How many of those match the filters. */
  total: number;
  page: number;
  leads: ServerLead[];
}

/** GET /api/sales/leads/facets: the counts shown next to each filter choice. */
export interface OpenFacets {
  open: number;
  has: Record<string, number>;
  states: Record<string, number>;
  /** For each state, its cities and how many open leads each has. */
  cities: Record<string, Record<string, number>>;
  groups: Record<string, number>;
}

export interface Bootstrap {
  /** How many open leads each service has. */
  openCounts: Record<string, number>;
  me: Me;
  category: string;
  workspaces: Workspace[];
  leads: ServerLead[];
  notices: Notice[];
  messages: Message[];
  reads: string[];
  targets: Record<string, number>;
  coupons: OwnCoupon[];
}

/** Google Business categories: [name, industry group index, worldwide businesses]. */
export type GbcCategory = [string, number, number];
export interface GbcData {
  groups: string[];
  cats: GbcCategory[];
}

export interface ReportTotals {
  assigned: number;
  contacted: number;
  didntPick: number;
  followUp: number;
  meetings: number;
  won: number;
  lost: number;
  invalid: number;
  openNow: number;
}
export interface ReportService extends ReportTotals {
  service: string;
}
export interface ReportMonth extends ReportTotals {
  month: string;
  label: string;
}
export interface Report {
  month: string;
  label: string;
  services: ReportService[];
  totals: ReportTotals;
  history: ReportMonth[];
}

/** A service as the page shows it: name, tile colours and the icon's SVG markup. */
export interface Service {
  id: string;
  name: string;
  t1: string;
  t2: string;
  icon: string;
}

export type Tab = 'info' | 'assigned' | 'kpi' | 'coupons' | 'profile';
export type KpiPeriod = 'today' | 'week' | 'month' | 'custom';
/** The three filter dropdowns. */
export type DdId = 'area' | 'city' | 'grp' | 'cat';

export interface AppState {
  /** Open leads ticked on the Leads tab, to be assigned together. */
  picked: string[];
  /** The assign button was pressed once and is waiting to be confirmed (a salesperson cannot hand a lead back). */
  pickArmed: boolean;
  user: string;
  service: string;
  tab: Tab;
  q: string;
  area: string;
  city: string;
  grp: number | '';
  cat: string;
  need: string[];
  /** Details a lead must NOT have (Reach only), e.g. leads without a website. */
  without: string[];
  /** Which dropdown or popup is open ('' for none). */
  open: string;
  sort: string;
  page: number;
  selected: string | null;
  showDetail: boolean;
  stageFilter: string;
  logStage: string;
  stgOpen: Record<string, boolean>;
  stgLead: string;
  calMonth: string;
  qf: string;
  closedOpen: boolean;
  /** Whether the Lost section (Lost and invalid leads) is expanded. */
  lostOpen: boolean;
  kpiPeriod: KpiPeriod;
  /** The custom range on KPIs, as YYYY-MM-DD. */
  kpiFrom: string;
  kpiTo: string;
  /** Which of From and To the calendar is open for ('' when closed), and the month it shows. */
  kpiCal: '' | 'from' | 'to';
  kpiCalMonth: string;
  read: Record<string, boolean>;
  /** The leads behind a KPI box, while Assigned shows only those; null otherwise. */
  kpiPick: string[] | null;
  /** Which modal is showing: a lead id, or the name of a sheet. */
  modal: string | null;
}

export interface FilterDrawerState {
  open: boolean;
  sec: DdId | '';
  q: string;
  needOpen: boolean;
  withoutOpen: boolean;
}

export interface DdItem {
  v: string;
  l: string;
  sub: string;
  n: number;
  w: number;
  zero: boolean;
}

export interface NoticeItem {
  id: string;
  kind: string;
  rank: number;
  late: number;
  title: string;
  sub: string;
  tag: string;
  svc: string;
  lead?: string;
  tab?: string;
  unread: boolean;
}

export interface QueueGroup {
  key: string;
  title: string;
  items: Lead[];
}

export interface ActivityNote {
  /** Written by the signed-in person, who alone may change it. */
  mine: boolean;
  id: number;
  text: string;
  t: number;
  edited: boolean;
}
export interface ActivityItem {
  stage: string;
  t: number;
  i: number;
  notes: ActivityNote[];
}

export interface OwnNote {
  lead: Lead;
  svc: string;
  stage: string;
  text: string;
  at: number;
}

export interface FoundNote {
  lead: Lead;
  svc: string;
  note: ClaimComment;
}

export interface Targets {
  contacted: number;
  meetings: number;
  won: number;
}

export interface TileSpec {
  t1: string;
  t2: string;
  g: string;
}
