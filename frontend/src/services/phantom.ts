/**
 * Phantom Hunter — API client
 */
import { API_BASE, errorText } from './api';

export interface CallSegment { segment: string; priority: number; reasons: string[] }
export interface PhProject {
  id: string; name: string; developer: string | null; city: string | null; state: string | null; country: string | null;
  lat: number | null; lon: number | null; capacity_mw: number | null; capacity_basis: string | null; target_year: number | null;
  power_partner: string | null; ai_density: boolean; stage: number; stage_name: string; reality_score: number;
  reality_mw: number; weakest_assumption: string | null; n_sources: number;
  call_segments: Record<string, CallSegment> | null; has_debate: boolean; last_seen: string | null;
  priority?: number; reasons?: string[];
}
export interface ArticleRef { url: string; title: string; source: string; published: string | null; text_kind: string }
export interface EvidenceItem { layer: string; detail: string; quote: string; date: string | null; article: ArticleRef | null }
export interface DebatePoint { claim: string; cites: string[]; from_missing_evidence?: boolean }
export interface Debate { bull: DebatePoint[]; bear: DebatePoint[]; verdict: string; reasoning: string; watch_for: string; evidence_ids: string[] }
export interface ProjectDetail extends PhProject {
  score_breakdown: { key?: string; term: string; delta: number | null; value?: number; why: string }[];
  debate: Debate | null;
  evidence: EvidenceItem[];
  anomalies: { kind: string; severity: string; message: string }[];
  mentions: { article: ArticleRef | null; verified_ratio: number; verification: Record<string, any>; data: Record<string, any> }[];
  ladder: { layer: string; reached: boolean; verified: boolean }[];
  grid_position?: GridPosition; grid_label?: string | null; power?: Partial<PowerBrief>; power_facts?: PowerFact[];
}
export interface Summary {
  projects: number; announced_mw: number; reality_mw: number;
  by_country: Record<string, { projects: number; announced_mw: number; reality_mw: number; with_capacity: number }>;
  by_state: { place: string; projects: number; announced_mw: number; reality_mw: number }[];
  stages: Record<string, number>;
  articles: { total: number; full_text: number; headline_only: number; relevant: number; extracted: number };
  data_date?: string | null; mentions: number; claims: number; claims_verified_pct: number | null; anomalies: Record<string, number>;
}
export interface Signal { project_id: string; project: string; layer: string; quote: string; date: string | null; source: string; url: string; reality_score: number; country: string | null }
export interface ChatAnswer { answer: string; sources: { id: string; project_id: string; name: string; url: string | null; title: string | null }[] }

export interface PilotStep { tool: string; target: string; reason: string; ran: boolean; result?: string }
export interface PilotSession { id: string; status: string; started_at: string | null; stats: { actions?: number; error?: string } | null; log: PilotStep[] | null }

const ALSO: Record<string, string> = { bangalore: 'bengaluru', gurgaon: 'delhi ncr', gurugram: 'delhi ncr', vizag: 'visakhapatnam', bombay: 'mumbai', calcutta: 'kolkata', madras: 'chennai', jio: 'reliance', ambani: 'reliance', aws: 'amazon' };
/** Every word of the search has to appear in the project's name, developer, place or stage. */
export function matches(p: PhProject, text: string): boolean {
  const hay = [p.name, p.developer, p.city, p.state, p.country, p.stage_name].join(' ').toLowerCase();
  return text.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w) || (ALSO[w] != null && hay.includes(ALSO[w])));
}


// Read-only demo build (VITE_DEMO=1): no server, every GET is a JSON file written by backend/app/phantom/demo.py
export const DEMO = import.meta.env.VITE_DEMO === '1';
const DEMO_BASE = `${import.meta.env.BASE_URL}demo/`;
/** Same rule as demo.file_name() in the backend. */
export const demoFile = (path: string) => `${path.replace(/^\//, '').replace(/[^A-Za-z0-9-]/g, '_')}.json`;

/** An expired session: drop the token and go to sign-in, which brings you back here afterwards. */
function expired(r: Response) {
  if (r.status !== 401 || DEMO) return;
  localStorage.removeItem('ph_signed_in');
  const here = location.pathname.replace(import.meta.env.BASE_URL.replace(/\/$/, ''), '') + location.search;
  location.replace(`${import.meta.env.BASE_URL}login?expired=1&from=${encodeURIComponent(here)}`);
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(DEMO ? DEMO_BASE + demoFile(path) : `${API_BASE}/phantom${path}`, DEMO ? undefined : { credentials: 'include' });
  expired(r);
  if (!r.ok) throw new Error(errorText(await r.json().catch(() => null)) || `HTTP ${r.status}`);
  return r.json();
}

async function post<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (DEMO) throw new Error('This is the read-only online demo. Hunts, questions and edits need the full app: see the README on GitHub.');
  const r = await fetch(`${API_BASE}/phantom${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
    body: body ? JSON.stringify(body) : undefined, signal,
  });
  expired(r);
  if (!r.ok) throw new Error(errorText(await r.json().catch(() => null)) || `HTTP ${r.status}`);
  return r.json();
}

export const phantom = {
  summary: () => get<Summary>('/summary'),
  projects: (q = '') => get<{ total: number; projects: PhProject[] }>(`/projects${q}`),
  whoToCall: (segment: string) => get<{ segment: string; projects: PhProject[] }>(`/who-to-call?segment=${segment}&limit=8`),
  project: (id: string) => get<ProjectDetail>(`/projects/${id}`),
  debate: (id: string, refresh = false) => post<Debate>(`/projects/${id}/debate${refresh ? '?refresh=true' : ''}`),
  ask: (question: string, history: string[] = [], signal?: AbortSignal) => post<ChatAnswer>('/ask', { question, history: history.slice(-3) }, signal),
  feedback: (kind: 'answer' | 'project', subject: string, useful: boolean, note?: string) => post<{ saved: boolean }>('/feedback', { kind, subject: subject.slice(0, 500), useful, note: note || null }),
  autopilot: () => get<{ sessions: PilotSession[] }>('/autopilot'),
  signals: () => get<{ signals: Signal[]; anomalies: { project_id: string; project: string; kind: string; severity: string; message: string }[] }>('/signals'),
  hunt: (region: string) => post<{ run_id: string; websocket_url: string }>('/hunt', { region, max_rounds: 2 }),
  run: (id: string) => get<{ status: string; stats: Record<string, unknown>; log: string[] }>(`/runs/${id}`),
  // Business exports — plain links (public, read-only data), so the browser handles the download
  exportXlsxUrl: DEMO ? `${DEMO_BASE}export.xlsx` : `${API_BASE}/phantom/export.xlsx`,
  exportCsvUrl: (table: string) => (DEMO ? `${DEMO_BASE}${table}.csv` : `${API_BASE}/phantom/export/${table}.csv`),
};

// API_BASE is relative ('/api/v1') when the backend serves the pages: the socket then goes to this same host
export const WS_BASE = API_BASE.startsWith('/')
  ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
  : API_BASE.replace('http://', 'ws://').replace('https://', 'wss://').replace('/api/v1', '');

// Evidence ladder on one scale, light to deep blue; setbacks in the peach family. All are text-safe on white.
export const STAGE_COLORS: Record<string, string> = {
  ANNOUNCED: '#6B6E9E', SITE: '#5A7FB5', APPROVED: '#4A74B0', POWER: '#3D69AC', BUILDING: '#2F5FA8', LIVE: '#1C3F7A',
  FINANCED: '#4A4D78', DELAYED: '#B0603E', CANCELLED: '#A3452A', OPPOSITION: '#A3452A', SCALED_DOWN: '#B0603E',
};

// likely >= 70% deep blue, at risk 45-70% muted ink, phantom risk < 45% deep peach
export const scoreColor = (s: number) => (s >= 0.7 ? '#2F5FA8' : s >= 0.45 ? '#6B6E9E' : '#A3452A');
/** A date as "20 Nov 2026" (the ISO form confused readers). */
export const fmtDate = (iso?: string | null) => (iso ? new Date(iso.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export const fmtMW = (mw: number | null | undefined) =>
  mw == null ? '—' : mw >= 1000 ? `${(mw / 1000).toFixed(mw >= 10000 ? 0 : 1)} GW` : `${Math.round(mw)} MW`;

// ───────────── Power forensics, model, timeline, backtest ─────────────
export type GridPosition = 'ENERGIZED' | 'AGREEMENT' | 'POWER_DEAL' | 'UNDER_CONSTRUCTION' | 'APPLIED' | 'NO_EVIDENCE';
export interface PowerFact { field: string; value: string | number; quote: string; planned: boolean; article?: ArticleRef | null }
export interface PowerBrief {
  grid_position: GridPosition; grid_label: string; secured: boolean; utilities: string[]; grid_kv: number | null; grid_mva: number | null;
  substation: string | null; onsite: string[]; renewable: string[]; cooling: string[]; rack_kw: number | null; pue: number | null; water: string[];
  contractors: string[]; equipment: string[]; financiers: string[]; n_facts: number;
  basis_quote?: string | null;   // the sentence the grid position rests on
}
export interface Share { mw: number; share: number | null; projects: number }
export interface PowerHeadline {
  projects: number; announced_mw: number; grid: Record<GridPosition, { projects: number; mw: number }>;
  secured_mw: number; unsecured_mw: number; secured_share: number | null; pipeline_mw: number;
  pipeline_secured: Share; pipeline_unsecured: Share; btm_signal: Share; liquid_cooling_signal: Share; low_water_signal: Share;
  renewable_signal: Share; no_utility_named: Share; coverage: Record<string, number>; with_any_fact: number;
}
export type PowerProject = PhProject & { grid_position: GridPosition; grid_label: string | null; power: Partial<PowerBrief> };
export interface PowerView { headline: PowerHeadline; labels: Record<GridPosition, string>; projects_by_position: Record<GridPosition, PowerProject[]>; note: string }
export interface DeveloperRow {
  developer: string; countries: string; projects: number; announced_mw: number; reality_mw: number; live: number; building: number;
  pre_construction: number; live_mw: number; secured_mw: number; judged: number; built_of_judged: number; build_rate: number | null;
  months_to_ground: number | null; timed_projects: number;
}
export interface ModelProject { id: string; name: string; developer: string | null; country: string | null; state: string | null; capacity_mw: number | null; stage: number; cancelled: boolean; terms: string[]; score: number }
export interface ScoreModel {
  layers: string[]; priors: { stated: number[]; active: number[]; fitted: number[] | null };
  calibration: { cases: number; projects: number; cutoffs: string[]; fitted_on: string; shrink: number } | null;
  weights: Record<string, number>; weight_labels: Record<string, string>; projects: ModelProject[];
}
export interface TimelineProject {
  id: string; name: string; developer: string | null; country: string | null; city: string | null; lat: number | null; lon: number | null;
  capacity_mw: number | null; first_seen: string; events: { layer: string; date: string }[]; stage: number; reality_score: number; grid_position: GridPosition;
}
export interface Timeline { projects: TimelineProject[]; from: string | null; to: string | null; undated: number }
export interface Reliability { bucket: string; n: number; predicted: number; observed: number }
export interface Evaluation {
  n: number; projects: number; base_rate: number; brier: number; auc: number | null; baselines: { base_rate: number; flat_35: number; stage_only: number };
  auc_stage_only: number | null; table: Reliability[]; brier_ci?: [number, number] | null; auc_ci?: [number, number] | null;
  phantom_calls: { n: number; right: number; accuracy: number | null }; likely_calls: { n: number; right: number; accuracy: number | null };
}
export interface BacktestCase {
  project_id: string; name: string; developer: string | null; country: string; cutoff: string; stage_then: string; stage_now: string;
  progressed: boolean; score_stated: number; score_fitted: number; news_after: number; sources_then: number;
}
export interface Backtest {
  generated: string; rows: BacktestCase[]; cutoffs: string[]; fit_cutoffs: string[]; fit_cases: { n: number; projects: number };
  fitted: Record<string, number>; assumed: Record<string, number>; shrink: number; mature_years: number; bands: { phantom: number; likely: number };
  fitted_priors: { layer: string; assumed: number; n: number; progressed: number; observed: number | null; fitted: number }[];
  pooled: Evaluation; assumed_mature: Evaluation; assumed_mature_pre: Evaluation; cv: Evaluation; cv_pre: Evaluation;
  by_cutoff: Record<string, Evaluation>; by_cutoff_pre_construction: Record<string, Evaluation>;
}

export const lab = {
  power: (country = '') => get<PowerView>(`/power${country ? `?country=${country}` : ''}`),
  developers: (min = 1) => get<{ developers: DeveloperRow[]; total: number; note: string }>(`/developers?min_projects=${min}&limit=300`),
  model: () => get<ScoreModel>('/model'),
  timeline: () => get<Timeline>('/timeline'),
  backtest: () => get<Backtest>('/backtest'),
};

export const GRID_COLORS: Record<GridPosition, string> = {
  // text-safe on white: secured positions in deep blue, fading to muted ink, no evidence in deep peach
  ENERGIZED: '#2F5FA8', AGREEMENT: '#3D69AC', POWER_DEAL: '#4A74B0', UNDER_CONSTRUCTION: '#5A7FB5', APPLIED: '#6B6E9E', NO_EVIDENCE: '#A3452A',
};
export const GRID_ORDER: GridPosition[] = ['ENERGIZED', 'AGREEMENT', 'POWER_DEAL', 'UNDER_CONSTRUCTION', 'APPLIED', 'NO_EVIDENCE'];
export const pct = (x: number | null | undefined, digits = 0) => (x == null ? '—' : `${(x * 100).toFixed(digits)}%`);

// ───────────── Workbench: merge review, import, investigator ─────────────
export interface ReviewProject { id: string; anchor: string; name: string; developer: string | null; country: string | null; city: string | null; capacity_mw: number | null; stage: number; reality_score: number; n_sources: number; first_seen: string | null }
export interface MergeCandidate { a: ReviewProject; b: ReviewProject; score: number; reasons: string[]; kind: 'same_developer' | 'cross_developer'; double_counted_mw: number | null }
export interface ImportRow {
  row: number; name: string; developer: string | null; city: string | null; country: string | null; capacity_mw: number | null; matched: boolean; why: string[];
  confidence?: number; project_id?: string; project?: string; reality_score?: number; stage?: number; grid_position?: GridPosition; weakest_assumption?: string; n_sources?: number; in_scope?: boolean;
}
export interface ImportResult { rows: ImportRow[]; summary: { rows: number; matched: number; unmatched: number; announced_mw: number; matched_mw: number; reality_mw: number } }
export interface TraceStep { step: number; thought: string; action: string; result: unknown }

export const bench = {
  candidates: () => get<{ candidates: MergeCandidate[]; decided: { a: ReviewProject; b: ReviewProject; decision: string }[]; double_counted_mw: number; note: string }>('/merge-candidates'),
  decide: (a: string, b: string, decision: 'merge' | 'distinct') => post<{ decision: string; rebuilt: Record<string, number> | null }>('/merge-decisions', { a, b, decision }),
  importCsv: (csv: string) => post<ImportResult>('/import', { csv }),
  investigate: (id: string) => post<{ run_id: string; websocket_url: string }>(`/projects/${id}/investigate`),
};
