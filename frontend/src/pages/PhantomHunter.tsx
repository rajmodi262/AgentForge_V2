/**
 * Phantom Hunter — Overview
 *
 * One finding, the headline numbers, Ask the Tracker, the full project table,
 * then who to call this month, the latest verified quotes, anomalies,
 * announced vs real by place and the evidence ladder. Hunts and exports sit
 * in the Actions menu; the globe lives on the Explore page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { Glossary, PhantomNav, PageHead, Ring, Stat, H, Chip, Icon, Fail, card, pill, press, mono, menuItem, menuHead, CountUp } from '../components/phantomUi';
import Feedback from '../components/Feedback';
import AutopilotCard from '../components/AutopilotCard';
import { colors, radii } from '../styles/tokens';
import { DEMO, matches, phantom, lab, fmtMW, fmtDate, pct, scoreColor, STAGE_COLORS, WS_BASE, type PhProject, type PowerHeadline, type Summary, type ChatAnswer, type Signal } from '../services/phantom';

const LADDER = ['ANNOUNCED', 'SITE', 'APPROVED', 'POWER', 'BUILDING', 'LIVE'];
const COUNTRIES = ['India', 'Malaysia', 'Singapore', 'Indonesia'];
// label, key, numeric, width, what the column means (shown on hover)
const COLS: [string, keyof PhProject, boolean, string, string][] = [
  ['Project', 'name', false, '25%', ''], ['Developer', 'developer', false, '14%', ''], ['Where', 'city', false, '11%', ''],
  ['Announced MW', 'capacity_mw', true, '10%', 'The size the news states, in megawatts'], ['Stage', 'stage', false, '10%', 'The highest rung of the evidence ladder with verified evidence'],
  ['Reality score', 'reality_score', false, '13%', 'Estimated chance the project reaches construction'],
  ['Reality-weighted MW', 'reality_mw', true, '10%', 'Announced MW × reality score'], ['Sources', 'n_sources', true, '7%', 'Different publishers reporting it (two pages of one website count once)']];
const mwCell = (mw: number | null | undefined) => (mw == null ? '—' : Math.round(mw).toLocaleString('en-US'));   // one unit per column, so it scans
const TEXT = new Set<keyof PhProject>(['name', 'developer', 'city']);
const SEGMENTS = [
  { key: 'power', label: 'Power and IPPs' },
  { key: 'electrical', label: 'Electrical equipment' },
  { key: 'cooling', label: 'Cooling' },
];
const field: React.CSSProperties = { padding: '8px 14px', background: colors.bgInput, color: colors.ink, border: `1px solid ${colors.borderLight}`, borderRadius: radii.pill, fontSize: 13, fontFamily: 'inherit' };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' };

export function ScorePill({ s }: { s: number }) {
  const c = scoreColor(s);
  return <span style={{ fontSize: 12, fontWeight: 700, color: c, background: `${c}14`, border: `1px solid ${c}33`, borderRadius: radii.pill, padding: '2px 9px', fontVariantNumeric: 'tabular-nums' }}>{Math.round(s * 100)}%</span>;
}

export function StagePill({ stage }: { stage: string }) {
  return <Chip color={STAGE_COLORS[stage] || colors.textMuted}>{stage}</Chip>;
}

/** Score as a bar: powder blue when likely enough, peach when it is a phantom risk (< 45%). */
// Stored anomaly text from before the score.py fix can end in ": null".
const cleanMsg = (m: string) => m.replace(/:\s*(null|none)?\s*$/i, '');

function ScoreBar({ s }: { s: number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }} title={`${Math.round(s * 100)}% likely to be built`}>
      <span style={{ width: 72, height: 8, borderRadius: radii.pill, background: colors.lavender, overflow: 'hidden' }}>
        <span style={{ display: 'block', width: `${Math.round(s * 100)}%`, height: '100%', background: s < 0.45 ? colors.peach : colors.blue }} />
      </span>
      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: scoreColor(s), minWidth: 34 }}>{Math.round(s * 100)}%</span>
    </span>
  );
}

/** The Overview's own actions, added to the shared Actions menu: a live hunt per country. */
function HuntItems({ hunting, startHunt }: { hunting: boolean; startHunt: (r: string) => void }) {
  return (
    <>
      <div style={menuHead(false)}>Hunt the news for new projects{hunting ? ' (running…)' : ''}</div>
      {DEMO ? <div style={{ ...menuItem, color: colors.textMuted }}>New hunts work in the full app only</div> : COUNTRIES.map((r) => (
        <button key={r} type="button" disabled={hunting} onClick={(e) => { startHunt(r.toLowerCase()); (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); }} style={{ ...menuItem, cursor: hunting ? 'wait' : 'pointer', opacity: hunting ? 0.55 : 1 }}>
          <Icon name="search" size={16} />Hunt {r}
        </button>
      ))}
    </>
  );
}

type Alert = { project_id: string; project: string; kind: string; severity: string; message: string };
/** One row per project: two warnings on one project read as a duplicate when listed apart. */
const groupAlerts = (as: Alert[]) => {
  const by = new Map<string, Alert & { messages: string[] }>();
  for (const a of as) {
    const g = by.get(a.project_id);
    if (g) { g.messages.push(cleanMsg(a.message)); if (a.severity === 'high') g.severity = 'high'; }
    else by.set(a.project_id, { ...a, messages: [cleanMsg(a.message)] });
  }
  return [...by.values()];
};

// Kept outside the page: a laptop model needs ~20 s, so the answer must still be there if you leave and come back.
let askMemo: { run: Promise<ChatAnswer>; answer?: ChatAnswer; asked: string[]; stop?: AbortController } | null = null;

export default function PhantomHunter() {
  const nav = useNavigate();
  const loc = useLocation();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [all, setAll] = useState<PhProject[]>([]);
  const [find, setFind] = useState(() => new URLSearchParams(loc.search).get('find') ?? '');   // Ctrl+K "see all" lands here
  const [stage, setStage] = useState('');
  const [sort, setSort] = useState<{ key: keyof PhProject; up: boolean }>({ key: 'reality_mw', up: false });
  const [rows, setRows] = useState(15);
  const [segment, setSegment] = useState('power');
  const [calls, setCalls] = useState<PhProject[]>([]);
  const [country, setCountry] = useState('');
  const [error, setError] = useState('');
  const [hunting, setHunting] = useState(false);
  const [huntLog, setHuntLog] = useState<string[]>([]);
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get('ask') ?? '');   // the scroll story's Ask box links here; the user still presses Ask
  const [answer, setAnswer] = useState<ChatAnswer | null>(askMemo?.answer ?? null);
  const [asking, setAsking] = useState(!!askMemo && !askMemo.answer);
  const [asked, setAsked] = useState<string[]>(askMemo?.asked ?? []);   // this conversation, so follow-ups work
  const [waited, setWaited] = useState(0);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const tableRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [power, setPower] = useState<PowerHeadline | null>(null);
  const known = useRef<Set<string> | null>(null);           // project ids before the hunt began
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([phantom.summary(), phantom.projects('?limit=1000')]);
      setSummary(s); setAll(p.projects); setError('');
      if (known.current) setFresh(new Set(p.projects.filter((x) => !known.current!.has(x.id)).map((x) => x.id)));
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { phantom.whoToCall(segment).then((r) => setCalls(r.projects)).catch(() => setCalls([])); }, [segment, summary]);
  useEffect(() => { phantom.signals().then((r) => { setSignals(r.signals); setAlerts(r.anomalies); }).catch(() => undefined); }, [summary]);
  useEffect(() => () => wsRef.current?.close(), []);
  useEffect(() => { lab.power('').then((r) => setPower(r.headline)).catch(() => setPower(null)); }, [summary]);

  const startHunt = async (region: string) => {
    if (!window.confirm(`Start a live hunt in ${region}? It reads new articles and runs the AI model on each one, which takes several minutes and changes the tracker's data.`)) return;
    try {
      setHunting(true); setHuntLog([`Starting a hunt in ${region}…`]);
      known.current = new Set(all.map((x) => x.id)); setFresh(new Set());
      const r = await phantom.hunt(region);
      const ws = new WebSocket(`${WS_BASE}${r.websocket_url}`);
      wsRef.current = ws;
      const lost = () => { setHunting(false); setHuntLog((l) => /^(Hunt |Lost )/.test(l[l.length - 1] || '') ? l : [...l, 'Lost the live connection; the hunt may still be running. Reload to see results.']); };
      ws.onerror = lost; ws.onclose = lost;
      ws.onmessage = (ev) => {
        let d; try { d = JSON.parse(ev.data); } catch { return; }
        const events = d.type === 'catchup' ? d.events : [d];
        for (const e of events) {
          if (e.type === 'hunt_finished') { setHunting(false); setHuntLog((l) => [...l, `Hunt ${e.status}`]); load(); }
          else if (e.content) {
            setHuntLog((l) => [...l.slice(-40), `[${e.agent}] ${e.content}`]);
            if (e.agent === 'Resolver') load();   // new projects appear in the table as soon as they are resolved
          }
        }
      };
    } catch (e) { setHunting(false); setHuntLog((l) => [...l, `Failed: ${(e as Error).message}`]); }
  };

  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const show = (m: NonNullable<typeof askMemo>) => m.run.then(() => { if (alive.current && askMemo === m) { setAnswer(m.answer!); setAsked(m.asked); setAsking(false); } });
  useEffect(() => { if (askMemo && !askMemo.answer) show(askMemo); }, []);   // a question still running from an earlier visit
  useEffect(() => {
    if (!asking) return;
    setWaited(0);
    const t = setInterval(() => setWaited((w) => w + 1), 1000);
    return () => clearInterval(t);
  }, [asking]);

  const ask = () => {
    const question = q.trim();
    if (!question || asking) return;
    setAsking(true); setAnswer(null); setQ('');
    const m: NonNullable<typeof askMemo> = { asked, run: Promise.resolve(null as unknown as ChatAnswer), stop: new AbortController() };
    m.run = phantom.ask(question, asked, m.stop!.signal).then(
      (a) => { m.answer = a; m.asked = [...asked, question]; return a; },
      (e) => { m.answer = { answer: `Error: ${(e as Error).message}`, sources: [] }; return m.answer; });
    askMemo = m; show(m);
  };
  const newTopic = () => { askMemo = null; setAsked([]); setAnswer(null); };
  const cancel = () => { askMemo?.stop?.abort(); askMemo = null; setAsking(false); setAnswer(null); };
  // a filter typed while the table sits low on the screen: bring the rows into view
  useEffect(() => {
    const el = tableRef.current;
    if ((find || country || stage) && el && el.getBoundingClientRect().top > window.innerHeight * 0.45) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [find, country, stage]);

  const table = useMemo(() => all.filter((p) => (!country || p.country === country) && (!stage || p.stage_name === stage) && matches(p, find)).sort((a, b) => {
    if (fresh.size && fresh.has(a.id) !== fresh.has(b.id)) return fresh.has(a.id) ? -1 : 1;   // new from this hunt first
    const x = a[sort.key], y = b[sort.key];
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;      // blanks last, whichever way it is sorted
    const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    if (d) return sort.up ? d : -d;
    return (b.reality_mw || 0) - (a.reality_mw || 0) || a.name.localeCompare(b.name);   // ties: bigger real capacity, then name
  }), [all, country, stage, find, sort, fresh]);
  const phantomMw = summary ? summary.announced_mw - summary.reality_mw : 0;
  const pctReal = summary && summary.announced_mw ? summary.reality_mw / summary.announced_mw : 0;
  const td: React.CSSProperties = { padding: '10px 10px', borderBottom: `1px solid ${colors.border}` };

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <PhantomNav actions={<HuntItems hunting={hunting} startHunt={startHunt} />} />
        {/* Hero: the finding on the sky band and the ring of real vs phantom */}
        <PageHead kicker={`Data-centre pipeline in India, Malaysia, Singapore and Indonesia${summary?.data_date ? `. Newest article: ${fmtDate(summary.data_date)}` : ''}`}
          title={summary ? `Only ${Math.round(pctReal * 100)}% of the ${fmtMW(summary.announced_mw)} announced is backed by evidence` : 'Phantom Hunter'}
          visual={
            summary && (
              <div style={{ textAlign: 'center' }}>
                <Ring share={pctReal} label="backed by evidence" />
                <div style={{ fontSize: 12.5, color: colors.ink, marginTop: 8, display: 'flex', gap: 12, justifyContent: 'center' }}>
                  <span><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: colors.blueDeep, marginRight: 5 }} />backed</span>
                  <span><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: colors.peach, marginRight: 5 }} />not backed yet</span>
                </div>
              </div>
            )
          }>
          Every announced data centre is a promise. Software agents (small programs, some using an AI model) read the public news, check every claim against its article, and score how likely each project is to be built.
        </PageHead>
        {error && <div style={{ marginBottom: 16 }}><Fail msg={error} /></div>}

        {/* Headline numbers */}
        {summary && (
          // one loud number (the capacity split) and two quiet ones, instead of five cards of equal weight
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2.3fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 14, marginBottom: 16 }}>
            <div style={{ ...card }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: colors.textMuted }}>Announced capacity, and how much of it is backed by evidence</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '2.3rem', fontWeight: 800, color: colors.ink, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}><CountUp text={fmtMW(summary.announced_mw)} /></span>
                <span style={{ fontSize: 13, color: colors.textMuted }}>announced by the {Object.values(summary.by_country).reduce((a, c) => a + (c.with_capacity || 0), 0)} of {summary.projects} projects that state a size</span>
              </div>
              <div role="img" aria-label={`${fmtMW(summary.reality_mw)} reality-weighted, ${fmtMW(phantomMw)} not backed yet`} style={{ display: 'flex', height: 12, borderRadius: radii.pill, overflow: 'hidden', margin: '12px 0 10px', background: colors.lavender }}>
                <div style={{ width: `${pctReal * 100}%`, background: colors.blueDeep }} />
                <div style={{ flex: 1, background: colors.peach }} />
              </div>
              <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', fontSize: 13.5, color: colors.ink, lineHeight: 1.45 }}>
                <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: colors.blueDeep, marginRight: 6 }} /><b>{fmtMW(summary.reality_mw)} reality-weighted</b> ({Math.round(pctReal * 100)}%): each project's MW × its chance of being built</span>
                <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: colors.peach, marginRight: 6 }} /><b>{fmtMW(phantomMw)} not backed yet</b>: the rest of what was announced</span>
              </div>
            </div>
            {power && <div {...press(() => nav('/phantom/power'))} style={{ display: 'flex', cursor: 'pointer' }} title="Open the Power page">
              <Stat small label="Secured grid position" value={pct(power.secured_share)} sub="of announced MW is operating or has a signed grid agreement. Open Power ›" color={colors.blueDeep} />
            </div>}
            <Stat small label="Claims verified" value={summary.claims_verified_pct != null ? `${summary.claims_verified_pct}%` : '—'} sub={`of ${summary.claims.toLocaleString()} claims were found word for word in their article`} />
          </div>
        )}

        {summary && (
          <div style={{ ...card, padding: '12px 18px', marginBottom: 16, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', fontSize: 13.5, color: colors.ink, lineHeight: 1.5 }}>
            <span style={{ flex: 1, minWidth: 280 }}>
              <b>How sure is this?</b> Added up, the scores size the pipeline well. For a single project not yet under construction, the back-test shows the score is no better than chance yet: read it as a portfolio estimate, not a pick list.
            </span>
            <button type="button" onClick={() => nav('/phantom/calibration')} style={{ ...pill('ghost'), padding: '6px 14px', fontSize: 13 }}>See the test</button>
            <button type="button" onClick={() => { const d = document.getElementById('how') as HTMLDetailsElement | null; if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth' }); } }} style={{ ...pill('ghost'), padding: '6px 14px', fontSize: 13 }}>What GW, MW and phantom mean</button>
          </div>
        )}

        {/* Ask the Tracker + live hunt */}
        <div style={{ display: 'grid', gridTemplateColumns: huntLog.length ? 'minmax(0,1.4fr) minmax(0,1fr)' : '1fr', gap: 16, marginBottom: 16 }}>
          <div style={card}>
            <H note="an AI model sorts the question, the project database computes the answer; every named project links to its article">Ask the Tracker</H>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: colors.bgInput, border: `1px solid ${colors.borderLight}`, borderRadius: radii.pill, padding: '6px 6px 6px 18px' }}>
              <span style={{ color: colors.textMuted, display: 'flex' }}><Icon name="search" /></span>
              <input aria-label="Your question" autoFocus={q !== ''} disabled={DEMO} value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask()}
                placeholder={DEMO ? 'Questions work in the full app only: see the README on GitHub' : 'Which Johor projects are most likely real? Who should a transformer supplier call?'}
                style={{ flex: 1, minWidth: 0, padding: '8px 4px', background: 'transparent', color: colors.ink, border: 'none', outline: 'none', fontSize: 15, fontFamily: 'inherit' }} />
              <button type="button" onClick={ask} disabled={asking || DEMO} style={{ ...pill('primary'), padding: '10px 22px', cursor: DEMO ? 'not-allowed' : 'pointer', opacity: DEMO ? 0.5 : 1 }}>{asking ? 'Thinking…' : 'Ask'}</button>
            </div>
            {asking && (
              <div role="status" aria-live="polite" style={{ marginTop: 12, fontSize: 13.5, color: colors.textMuted, lineHeight: 1.5 }}>
                <b style={{ color: colors.ink }}>Reading the tracker… {waited} s</b>. An AI model sorts the question, then the database computes the answer: a few seconds online, about 20 on a laptop model. You can open other pages meanwhile; the answer will wait here.{' '}
                <button type="button" onClick={cancel} style={{ ...linkBtn, color: colors.blueDeep, fontWeight: 600 }}>Cancel</button>
              </div>
            )}
            {answer && (
              <div role={answer.answer.startsWith('Error:') ? 'alert' : 'status'} style={{ marginTop: 14, fontSize: 14, lineHeight: 1.6, color: colors.ink }}>
                {asked.length > 0 && (
                  <div style={{ fontSize: 12.5, color: colors.textMuted, marginBottom: 6 }}>
                    {asked.slice(-3).join('  →  ')}{' '}
                    <button type="button" onClick={newTopic} style={{ ...linkBtn, color: colors.blueDeep, fontWeight: 600, marginLeft: 6 }}>New topic</button>
                  </div>
                )}
                <div style={{ whiteSpace: 'pre-line' }}>{answer.answer}</div>
                {answer.sources.length > 0 && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4, borderLeft: `3px solid ${colors.blue}`, paddingLeft: 12 }}>
                    {answer.sources.map((s) => (
                      <div key={s.id} style={{ fontSize: 12.5, color: colors.textMuted }}>
                        <b style={{ color: colors.blueDeep }}>[{s.id}]</b>{' '}
                        <button type="button" style={{ ...linkBtn, color: colors.ink, textDecoration: 'underline' }} onClick={() => nav(`/phantom/${s.project_id}`)}>{s.name}</button>
                        {s.url && <> · <a href={s.url} target="_blank" rel="noreferrer" style={{ color: colors.blueDeep }}>{s.title?.slice(0, 70)}</a></>}
                      </div>
                    ))}
                  </div>
                )}
                {asked.length > 0 && !answer.answer.startsWith('Error:') && <Feedback key={asked.length} kind="answer" subject={asked[asked.length - 1]} />}
              </div>
            )}
          </div>
          {huntLog.length > 0 && (
            <div style={{ ...card, fontSize: 12.5, color: colors.textMuted, maxHeight: 260, overflowY: 'auto' }}>
              <H note={hunting ? 'running' : 'finished'}>Live hunt</H>
              <div style={{ fontFamily: mono, fontSize: 11.5 }}>{huntLog.map((l, i) => <div key={i} style={{ marginBottom: 3 }}>{l}</div>)}</div>
            </div>
          )}
        </div>

        {/* Project table */}
        <div ref={tableRef} style={{ ...card, marginBottom: 16, scrollMarginTop: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
            <h2 style={{ fontWeight: 600, fontSize: 17, color: colors.ink, marginRight: 'auto' }}>
              {`All ${all.length} projects`}
              <span style={{ color: colors.textMuted, fontWeight: 400, fontSize: 13 }}>{table.length !== all.length ? `: ${table.length} match` : ''}, showing {Math.min(rows, table.length)}. Sorted by {COLS.find((c) => c[1] === sort.key)?.[0].toLowerCase()}, {sort.up ? 'smallest' : 'largest'} first; click a column title to sort</span>
            </h2>
            <input aria-label="Filter projects" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter by name, company or place" style={{ ...field, width: 240 }} />
            <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)} style={field}>
              <option value="">All countries</option>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} style={field}>
              <option value="">All stages</option>{LADDER.map((l) => <option key={l}>{l}</option>)}
            </select>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 900, tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 13.5, color: colors.ink }}>
              <colgroup>{COLS.map(([label, , , w]) => <col key={label} style={{ width: w }} />)}</colgroup>
              <thead>
                <tr style={{ color: colors.textMuted, fontSize: 12.5, textAlign: 'left' }}>
                  {COLS.map(([label, key, num, , what]) => (
                    <th key={label} aria-sort={sort.key === key ? (sort.up ? 'ascending' : 'descending') : 'none'} style={{ padding: '8px 10px', borderBottom: `1px solid ${colors.borderLight}`, fontWeight: 600, textAlign: num ? 'right' : 'left' }}>
                      <button type="button" onClick={() => setSort({ key, up: sort.key === key ? !sort.up : TEXT.has(key) })} title={`${what ? what + '. ' : ''}Click to sort`}
                        style={{ ...linkBtn, color: sort.key === key ? colors.ink : 'inherit' }}>{label}<span aria-hidden="true" style={{ opacity: sort.key === key ? 1 : 0.35 }}>{sort.key === key ? (sort.up ? ' ↑' : ' ↓') : ' ↕'}</span></button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.slice(0, rows).map((p) => (
                  <tr key={p.id} onClick={() => nav(`/phantom/${p.id}`)} style={{ cursor: 'pointer', background: fresh.has(p.id) ? colors.blueTint : undefined }}>
                    <td style={{ ...td, fontWeight: 600 }}>
                      <button type="button" onClick={(e) => { e.stopPropagation(); nav(`/phantom/${p.id}`); }} style={linkBtn}>{p.name}</button>
                      {p.ai_density && <span style={{ marginLeft: 6 }}><Chip color={colors.blueDeep} title="built for AI / high density">AI</Chip></span>}
                      {fresh.has(p.id) && <span style={{ marginLeft: 6 }}><Chip color={colors.peachDeep}>new in this hunt</Chip></span>}
                    </td>
                    <td style={{ ...td, color: colors.textMuted }}>{p.developer || '—'}</td>
                    <td style={{ ...td, color: colors.textMuted }}>{p.city || p.state || p.country || '—'}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{mwCell(p.capacity_mw)}</td>
                    <td style={td}><StagePill stage={p.stage_name} /></td>
                    <td style={td}><ScoreBar s={p.reality_score} /></td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{mwCell(p.reality_mw)}</td>
                    <td style={{ ...td, textAlign: 'right', color: colors.textMuted, fontVariantNumeric: 'tabular-nums' }}>{p.n_sources}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!table.length && <div style={{ padding: 14, color: colors.textMuted, fontSize: 13.5 }}>No project matches. Clear the filters to see all {all.length}.</div>}
          <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 10, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <span><span aria-hidden="true" style={{ display: 'inline-block', width: 18, height: 8, borderRadius: 4, background: colors.blue, marginRight: 6 }} />score 45% or more</span>
            <span><span aria-hidden="true" style={{ display: 'inline-block', width: 18, height: 8, borderRadius: 4, background: colors.peach, marginRight: 6 }} />below 45%: phantom risk</span>
            <span>Click any row to open its dossier. The filter matches name, developer, city and state (Kulai is in Johor).</span>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
            {table.length > rows && <button type="button" onClick={() => setRows((n) => n + 50)} style={pill('ghost')}>Show 50 more ({table.length - rows} left)</button>}
            <button type="button" onClick={() => nav('/phantom/explore')} style={pill('primary')}><Icon name="explore" size={16} />See them on the globe</button>
          </div>
        </div>

        {/* Who to call + latest quotes */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr)', gap: 16, marginBottom: 16 }}>
          <div style={card}>
            <H>Who to call this month</H>
            <div style={{ fontSize: 13, color: colors.textMuted, margin: '-6px 0 12px', lineHeight: 1.5 }}>For suppliers: projects likely to be built, still choosing what to buy, and close to the moment specifications are set (12 to 18 months before construction). Priority is scored 0 to 100.</div>
            <div role="group" aria-label="Buyer segment" style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
              {SEGMENTS.map((s) => (
                <button key={s.key} type="button" aria-pressed={segment === s.key} onClick={() => setSegment(s.key)} style={{ ...pill(segment === s.key ? 'primary' : 'ghost'), padding: '5px 12px', fontSize: 12.5 }}>{s.label}</button>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {calls.length === 0 && <div style={{ color: colors.textMuted, fontSize: 13 }}>No projects ranked yet.</div>}
              {calls.map((p, i) => (
                <div key={p.id} {...press(() => nav(`/phantom/${p.id}`))} style={{ padding: '10px 14px', borderRadius: 14, border: `1px solid ${colors.border}`, cursor: 'pointer', background: i === 0 ? colors.blueTint : colors.white }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: colors.ink }}>{i + 1}. {p.name}</div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: colors.blueDeep, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }} title="Priority, 0 to 100">priority {p.priority}</div>
                  </div>
                  <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{fmtMW(p.capacity_mw)} · {p.city || p.country} · <ScorePill s={p.reality_score} /></div>
                  <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 4 }}>{(p.reasons || []).join(' · ')}</div>
                </div>
              ))}
            </div>
          </div>
          <div style={card}>
            <H note="what changed, newest first">Latest verified quotes</H>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {signals.length === 0 && <div style={{ color: colors.textMuted, fontSize: 13 }}>No signals yet.</div>}
              {signals.map((s, i) => (
                <div key={i} {...press(() => nav(`/phantom/${s.project_id}`))} style={{ cursor: 'pointer', borderLeft: `3px solid ${colors.blue}`, paddingLeft: 12 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, flexWrap: 'wrap', color: colors.ink }}>
                    <StagePill stage={s.layer} /><b>{s.project}</b>
                    <span style={{ color: colors.textMuted, fontSize: 12 }}>{s.date?.slice(0, 10)} · {s.source}</span>
                  </div>
                  <div style={{ fontSize: 13.5, color: colors.textMuted, marginTop: 4, fontStyle: 'italic' }}>“{s.quote}”</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Anomalies + by place */}
        {summary && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 16, marginBottom: 16 }}>
            <div style={card}>
              <H note={alerts.length ? `the most serious, out of ${Object.values(summary.anomalies).reduce((a, b) => a + b, 0)} warnings; most of the rest are projects with no news for a year` : undefined}>{alerts.length ? 'Warnings worth a second look' : 'Nothing unusual detected'}</H>
              {alerts.length === 0 && <div style={{ color: colors.textMuted, fontSize: 13 }}>Nothing unusual detected across the tracked projects.</div>}
              <div>
                {groupAlerts(alerts).map((a) => (
                  <div key={a.project_id} {...press(() => nav(`/phantom/${a.project_id}`))} style={{ cursor: 'pointer', fontSize: 13.5, marginBottom: 10, display: 'flex', gap: 10, alignItems: 'baseline', color: colors.ink }}>
                    <Chip color={a.severity === 'high' ? colors.peachDeep : colors.textMuted} title={a.severity === 'high' ? 'Serious: cancelled, a big size cut or a long delay' : 'Worth checking'}>{a.severity === 'high' ? 'serious' : 'check'}</Chip>
                    <span><b>{a.project}</b>{a.messages.map((m, i) => <span key={i} style={{ display: 'block', color: colors.textMuted }}>{m}</span>)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div style={card}>
              <H>{summary.by_state[0] ? `${summary.by_state[0].place} announces the most, but only ${fmtMW(summary.by_state[0].reality_mw)} of it looks real` : 'Announced vs real, by place'}</H>
              {summary.by_state.slice(0, 9).map((s) => {
                const max = summary.by_state[0]?.announced_mw || 1;
                return (
                  <div key={s.place} style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: colors.ink }}>
                      <span>{s.place} <span style={{ color: colors.textMuted }}>({s.projects} projects)</span></span>
                      <span style={{ color: colors.textMuted, fontVariantNumeric: 'tabular-nums' }}>{fmtMW(s.reality_mw)} / {fmtMW(s.announced_mw)}</span>
                    </div>
                    <div style={{ height: 10, background: colors.peachTint, borderRadius: radii.pill, marginTop: 4, width: `${(100 * s.announced_mw) / max}%`, position: 'relative', overflow: 'hidden' }}>
                      <div style={{ position: 'absolute', inset: 0, width: `${s.announced_mw ? (100 * s.reality_mw) / s.announced_mw : 0}%`, background: colors.blue, borderRadius: radii.pill }} />
                    </div>
                  </div>
                );
              })}
              <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 8 }}>
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: colors.blue, marginRight: 6 }} />reality-weighted
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: colors.peachTint, margin: '0 6px 0 14px' }} />announced, not backed yet
                <div style={{ marginTop: 4 }}>The 9 places with the most announced MW. All places are in the table and the Excel download.</div>
              </div>
            </div>
          </div>
        )}

        {/* Evidence ladder + Explore */}
        {summary && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)', gap: 16, marginBottom: 16 }}>
            <div style={card}>
              <H>{`${Math.round((100 * (summary.stages.ANNOUNCED || 0)) / Math.max(1, summary.projects))}% of projects have never moved past the announcement`}</H>
              {LADDER.map((l) => {
                const n = summary.stages[l] || 0;
                const max = Math.max(1, ...Object.values(summary.stages));
                return (
                  <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 9 }}>
                    <div style={{ width: 96 }}><StagePill stage={l} /></div>
                    <div style={{ flex: 1, height: 12, background: colors.lavender, borderRadius: radii.pill }}>
                      <div style={{ width: `${(100 * n) / max}%`, height: '100%', background: l === 'ANNOUNCED' ? '#B9B7D9' : colors.blue, borderRadius: radii.pill }} />
                    </div>
                    <div style={{ width: 34, textAlign: 'right', fontSize: 13, fontVariantNumeric: 'tabular-nums', color: colors.ink }}>{n}</div>
                  </div>
                );
              })}
              <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 10 }}>LIVE means at least one phase is operating, not the whole campus.</div>
              <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 8 }}>
                The scouts found {summary.articles.total.toLocaleString()} articles; {summary.articles.relevant.toLocaleString()} were about a data-centre project. {summary.articles.full_text.toLocaleString()} could be read in full, the rest only by headline.
              </div>
            </div>
            <div {...press(() => nav('/phantom/explore'))} style={{ ...card, cursor: 'pointer', background: `radial-gradient(circle at 70% 40%, ${colors.white} 0%, ${colors.blueTint} 60%, ${colors.lavender} 100%)`, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: 220 }}>
              <div>
                <div style={{ color: colors.blueDeep, display: 'flex' }}><Icon name="explore" size={36} /></div>
                <h2 style={{ fontWeight: 600, fontSize: 19, color: colors.ink, margin: '12px 0 6px' }}>Every project on the globe</h2>
                <div style={{ fontSize: 13.5, color: colors.textMuted, lineHeight: 1.55 }}>Bars show announced MW against reality-weighted MW. Filter by country, switch to grid position, click a project to open it.</div>
              </div>
              <span style={{ ...pill('primary'), alignSelf: 'flex-start', marginTop: 14 }}>Open Explore →</span>
            </div>
          </div>
        )}

        <AutopilotCard />

        {/* How it works */}
        <details id="how" style={{ ...card, padding: '1rem 1.25rem' }}>
          <summary style={{ fontWeight: 600, fontSize: 15, cursor: 'pointer', color: colors.ink }}>How it works, and what MW, PPA, phantom and AUC mean</summary>
          <div style={{ height: 12 }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            {[
              ['Scouts', 'Search Bing News, Google News and GDELT per city and developer; fetch articles politely (robots.txt, honest identity, rate-limited).'],
              ['Extractor', 'A local LLM (qwen2.5:7b) turns each article into projects, capacity and stage events — every claim with its quote.'],
              ['Evidence Miner', 'Deterministic rules find precise stage language ("broke ground", "commissioned") in sentences about the project; future tense never counts.'],
              ['Verifier', 'No LLM: every quote must exist in the article, numbers must parse, and a stage quote must actually describe that stage.'],
              ['Resolver', 'Merges "same project, different names" using facility codes, developer aliases, place and capacity agreement.'],
              ['Scorer', 'Transparent log-odds reality score on the evidence ladder, the weakest assumption, anomalies and who-to-call per segment.'],
            ].map(([t, d], i) => (
              <div key={t} style={{ padding: 14, borderRadius: 16, background: colors.bgInput }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6, color: colors.ink }}><span style={{ color: colors.blueDeep }}>{i + 1}.</span> {t}</div>
                <div style={{ fontSize: 13, color: colors.textMuted, lineHeight: 1.55 }}>{d}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 12 }}>
            "Power" means secured — a PPA, grid connection or substation — never just a mention of power. The starting probabilities are fitted from a backtest and tested out of sample: it validates the score for ruling projects out, not yet for picking winners (see the Calibration lab).
          </div>
          <h3 style={{ fontSize: 15, margin: '16px 0 8px', color: colors.ink }}>Glossary</h3>
          <Glossary />
        </details>
      </div>
    </DashboardLayout>
  );
}
