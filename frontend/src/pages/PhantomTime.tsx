/**
 * Phantom Hunter — Time machine
 *
 * Two ways to travel:
 *   History  drag (or play) from 2019 to today and watch projects appear and climb the
 *            evidence ladder — or sit at ANNOUNCED for years.
 *   Replay   stand at a backtest cutoff, see what the score predicted using only the news
 *            published by then, then reveal what actually happened.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import type { GlobeItem } from '../components/RealityGlobe';

// same spiral as the globe (kept here so the 3D chunk still loads lazily)
const spreadSpot = (lat: number, lon: number, n: number): [number, number] => (n ? [lat + Math.sin(n * 2.39996) * 0.42 * Math.sqrt(n), lon + Math.cos(n * 2.39996) * 0.42 * Math.sqrt(n)] : [lat, lon]);
import { PhantomNav, PageHead, H, Chip, card, pill, Icon, display, Loading, Fail, press } from '../components/phantomUi';
import { colors } from '../styles/tokens';
import { lab, fmtMW, fmtDate, pct, scoreColor, STAGE_COLORS, type Backtest, type BacktestCase, type Timeline, type TimelineProject } from '../services/phantom';

const RealityGlobe = lazy(() => import('../components/RealityGlobe'));
// light stand-in while the 3D globe downloads, same height so the page does not jump
const GlobeWait = () => (
  <div style={{ height: 480, borderRadius: 16, background: `linear-gradient(180deg, ${colors.blueTint}, ${colors.lavender})`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textMuted, fontSize: 14 }}>
    Loading the globe…
  </div>
);

const LADDER =['ANNOUNCED', 'SITE', 'APPROVED', 'POWER', 'BUILDING', 'LIVE'];
const DAY = 86400000;
const START = Date.parse('2019-01-01');
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const nice = (t: number) => new Date(t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

// dates parsed once on load, so a Play tick only compares numbers
type TP = TimelineProject & { _t: number; _ev: { s: number; t: number }[] };

function stageAt(p: TP, t: number): number {
  let s = 0;
  for (const e of p._ev) if (e.t <= t && e.s > s) s = e.s;
  return s;
}

/** Spread projects that share a city, once, so bars stay put while time moves. */
function spread(ps: TimelineProject[]): TP[] {
  const seen: Record<string, number> = {};
  return ps.filter((p) => p.lat != null && p.lon != null).map((p) => {
    const k = `${p.lat},${p.lon}`; const n = (seen[k] = (seen[k] || 0) + 1) - 1;
    const [lat, lon] = spreadSpot(p.lat!, p.lon!, n);
    return { ...p, lat, lon, _t: Date.parse(p.first_seen), _ev: p.events.map((e) => ({ s: LADDER.indexOf(e.layer), t: Date.parse(e.date) })) };
  });
}

export default function PhantomTime() {
  const nav = useNavigate();
  const [tl, setTl] = useState<Timeline | null>(null);
  const [bt, setBt] = useState<Backtest | null>(null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'history' | 'replay'>('history');
  const [t, setT] = useState(Date.now);       // opens on the newest news; Play replays from 2019
  const [allRows, setAllRows] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [cutoff, setCutoff] = useState('');
  const [revealed, setRevealed] = useState(false);
  const end = useRef(Date.now());
  const itemCache = useRef(new Map<string, GlobeItem & { _stage: number }>());   // same object while a bar is unchanged, so the globe skips it

  useEffect(() => {
    lab.timeline().then((x) => {
      // the slider ends at the newest dated news, not at today: "known by" must be a date the data reaches
      const newest = Math.max(...x.projects.flatMap((p) => [Date.parse(p.first_seen), ...p.events.map((e) => Date.parse(e.date))]).filter(Number.isFinite));
      if (Number.isFinite(newest)) { end.current = Math.min(Date.now(), newest); setT(end.current); }
      setTl(x);
    }).catch((e) => setErr(e.message));
    lab.backtest().then((b) => { setBt(b); setCutoff(b.fit_cutoffs[b.fit_cutoffs.length - 1] || b.cutoffs[0]); }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setT((x) => { const n = x + 21 * DAY; if (n >= end.current) { setPlaying(false); return end.current; } return n; }), 60);
    return () => clearInterval(id);
  }, [playing]);

  const all = useMemo(() => (tl ? spread(tl.projects) : []), [tl]);
  const now = mode === 'replay' && cutoff ? Date.parse(cutoff) : t;
  const known = useMemo(() => all.filter((p) => p._t <= now), [all, now]);
  const cases = useMemo(() => {
    const m: Record<string, BacktestCase> = {};
    if (bt) for (const r of bt.rows) if (r.cutoff === cutoff) m[r.project_id] = r;
    return m;
  }, [bt, cutoff]);

  const items: (GlobeItem & { _stage: number })[] = useMemo(() => known.map((p) => {
    const s = stageAt(p, now);
    const score = cases[p.id]?.score_fitted ?? p.reality_score;
    const key = `${p.id}|${s}|${score}`;
    let it = itemCache.current.get(key);
    if (!it) { it = { id: p.id, name: p.name, lat: p.lat, lon: p.lon, capacity_mw: p.capacity_mw, reality_score: score, stage_name: LADDER[s], city: p.city, country: p.country, _stage: s }; itemCache.current.set(key, it); }
    return it;
  }), [known, now, cases]);
  const shown = mode === 'replay' ? items.filter((i) => cases[i.id]) : items;

  const stats = useMemo(() => {
    const mw = (ps: TP[]) => ps.reduce((a, p) => a + (p.capacity_mw || 0), 0);
    return { n: known.length, announced: mw(known), built: mw(known.filter((p) => stageAt(p, now) >= 4)), builtNow: mw(known.filter((p) => p.stage >= 4)) };
  }, [known, now]);

  // quarterly series for the strip under the slider
  const series = useMemo(() => {
    const out: { t: number; n: number; built: number }[] = [];
    for (let q = START; q <= end.current; q += 91 * DAY) {
      const k = all.filter((p) => p._t <= q);
      out.push({ t: q, n: k.length, built: k.filter((p) => stageAt(p, q) >= 4).length });
    }
    return out;
  }, [all]);
  const maxN = Math.max(1, ...series.map((s) => s.n));

  // hardest calls first: projects not yet under construction, closest to 50%. Already built or live sites prove nothing and go last.
  const built = (r: BacktestCase) => r.stage_then === 'BUILDING' || r.stage_then === 'LIVE';
  const replayRows = useMemo(() => Object.values(cases).sort((a, b) => Number(built(a)) - Number(built(b)) || Math.abs(a.score_fitted - 0.5) - Math.abs(b.score_fitted - 0.5)), [cases]);
  const pre = replayRows.filter((r) => r.stage_then !== 'BUILDING' && r.stage_then !== 'LIVE');
  const calledPhantom = pre.filter((r) => r.score_fitted < (bt?.bands.phantom ?? 0.45));
  const rightPhantom = calledPhantom.filter((r) => !r.progressed).length;

  const look = mode === 'history'
    ? { colorOf: (p: GlobeItem) => STAGE_COLORS[p.stage_name || 'ANNOUNCED'], fillOf: (p: GlobeItem) => 0.12 + 0.88 * (LADDER.indexOf(p.stage_name || 'ANNOUNCED') / 5),
        detailOf: (p: GlobeItem) => `${p.stage_name} as of ${nice(now)}`,
        legend: <>bar height = announced MW · fill and colour = how far up the evidence ladder <b style={{ color: colors.ink }}>on that date</b></> }
    : revealed
      ? { colorOf: (p: GlobeItem) => (cases[p.id]?.progressed ? colors.blueDeep : colors.peach), fillOf: (p: GlobeItem) => (cases[p.id]?.progressed ? 1 : 0.1),
          detailOf: (p: GlobeItem) => `${cases[p.id]?.progressed ? 'progressed' : 'no verified progress'} · was scored ${pct(cases[p.id]?.score_fitted)}`,
          legend: <><span style={{ color: colors.blueDeep }}>■</span> reached construction or operation &nbsp; <span style={{ color: colors.peach }}>■</span> no verified progress since</> }
      : { colorOf: (p: GlobeItem) => scoreColor(p.reality_score), fillOf: (p: GlobeItem) => p.reality_score,
          detailOf: (p: GlobeItem) => `scored ${pct(p.reality_score)} on ${cutoff}`,
          legend: <>fill and colour = the reality score <b style={{ color: colors.ink }}>as it stood on {cutoff}</b>, from news published by then</> };
  const seg = (on: boolean): React.CSSProperties => ({ ...pill(on ? 'primary' : 'ghost'), padding: '6px 12px' });

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <PhantomNav />
        <PageHead kicker="Time machine" title={mode === 'history' ? `The pipeline as of ${nice(t)}` : `What the score said on ${fmtDate(cutoff)}`}>
          {mode === 'history'
            ? 'Drag the date or press play. Projects appear when first reported and climb the ladder only when verified evidence is published. Most never leave the bottom rung.'
            : 'Go back to a past date (the cutoff), score every project using only the news published by then, and compare with what happened afterwards. This is how we test the score.'}
          {tl && <div style={{ fontSize: 13.5, marginTop: 8 }}>Shows the {tl.projects.length - tl.undated} projects whose news has a date; the other {tl.undated} of the tracker's {tl.projects.length} have no dated source, so they cannot be placed in time. Counts here are therefore lower than on the Overview.</div>}
        </PageHead>
        {err && <Fail msg={err} />}
        {!tl && !err && <Loading what="the timeline" />}

        {tl && (
          <>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['history', 'replay'] as const).map((m) => (
                <button key={m} onClick={() => { setMode(m); setPlaying(false); setRevealed(false); }} aria-pressed={mode === m}
                  style={{ ...pill(mode === m ? 'primary' : 'ghost') }}>
                  <Icon name={m === 'history' ? 'time' : 'calibration'} size={16} />{m === 'history' ? 'History' : 'Prediction replay'}
                </button>
              ))}
              {mode === 'replay' && bt && (
                <>
                  <span style={{ color: colors.textMuted, fontSize: 13, marginLeft: 8 }} title="The past date the score is computed at, using only news published by then">Score as of</span>
                  {bt.cutoffs.map((c) => (
                    <button key={c} onClick={() => { setCutoff(c); setRevealed(false); }} aria-pressed={cutoff === c} style={{ ...seg(cutoff === c), fontVariantNumeric: 'tabular-nums' }}>{c.slice(0, 7)}</button>
                  ))}
                  <button onClick={() => setRevealed((r) => !r)} style={{ ...pill(revealed ? 'ghost' : 'accent'), marginLeft: 'auto' }}>
                    {revealed ? <><Icon name="back" size={16} />Back to the prediction</> : <><Icon name="play" size={16} />Reveal what happened next</>}
                  </button>
                </>
              )}
              {mode === 'replay' && !bt && <span style={{ color: colors.textMuted, fontSize: 13 }}>No cached backtest — run <code>python -m app.phantom.backtest --cache</code>.</span>}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)', gap: 16, marginBottom: 16 }}>
              <div style={card}>
                {mode === 'history' && (
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <button onClick={() => { if (t >= end.current) setT(START); setPlaying((p) => !p); }} aria-label={playing ? 'Pause' : 'Play'}
                        style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', cursor: 'pointer', color: colors.ink, background: colors.blue, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {playing ? <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true"><rect x={2} y={1} width={3.5} height={12} rx={1} fill="currentColor" /><rect x={8.5} y={1} width={3.5} height={12} rx={1} fill="currentColor" /></svg> : <Icon name="play" size={18} />}
                      </button>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 11.5, color: colors.textMuted }}>{maxN} projects</div>
                        <svg viewBox={`0 0 ${series.length} 30`} preserveAspectRatio="none" style={{ width: '100%', height: 34, display: 'block', borderBottom: `1px solid ${colors.borderLight}` }} aria-hidden>
                          {series.map((s, i) => (
                            <g key={i} opacity={s.t <= t ? 1 : 0.3}>
                              <rect x={i + 0.12} width={0.76} y={30 - (30 * s.n) / maxN} height={(30 * s.n) / maxN} fill={colors.blue} />
                              <rect x={i + 0.12} width={0.76} y={30 - (30 * s.built) / maxN} height={(30 * s.built) / maxN} fill={colors.blueDeep} />
                            </g>
                          ))}
                        </svg>
                        <input type="range" aria-label="Date" aria-valuetext={iso(t)} min={START} max={end.current} step={7 * DAY} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} style={{ width: '100%', accentColor: colors.blueDeep, cursor: 'pointer' }} />
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: colors.textMuted }}>
                          {[2019, 2021, 2023, 2025].map((y) => <span key={y}>{y}</span>)}<span>newest news</span>
                        </div>
                        <div style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                          Each bar is one quarter: <span style={{ color: colors.blue }}>■</span> projects known by then &nbsp;<span style={{ color: colors.blueDeep }}>■</span> of which building or live
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                <Suspense fallback={<GlobeWait />}>
                  <RealityGlobe projects={shown} onPick={(id) => nav(`/phantom/${id}`)} height={480} look={look} />
                </Suspense>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {mode === 'history' ? (
                  <>
                    <div style={card}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: colors.textMuted }}>Known by {fmtDate(iso(t))}</div>
                      <div style={{ fontFamily: display, fontSize: '2.2rem', fontWeight: 700, marginTop: 4, color: colors.ink, fontVariantNumeric: 'tabular-nums' }}>{stats.n} <span style={{ fontSize: 14, color: colors.textMuted, fontWeight: 400, fontFamily: 'inherit' }}>project{stats.n === 1 ? '' : 's'} · {fmtMW(stats.announced)}</span></div>
                      <div style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', background: colors.peachTint, marginTop: 12 }}>
                        <div style={{ width: `${stats.announced ? (100 * stats.built) / stats.announced : 0}%`, background: colors.blueDeep, transition: 'width .2s' }} />
                        <div style={{ width: `${stats.announced ? (100 * Math.max(0, stats.builtNow - stats.built)) / stats.announced : 0}%`, background: colors.blue, transition: 'width .2s' }} />
                      </div>
                      <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 8, lineHeight: 1.6 }}>
                        <b style={{ color: colors.blueDeep }}>{fmtMW(stats.built)}</b> building or live on that date.<br />
                        <b style={{ color: colors.ink }}>{fmtMW(stats.builtNow)}</b> of the same projects are building or live today{stats.builtNow > stats.built && t >= end.current - 7 * DAY ? `; ${fmtMW(stats.builtNow - stats.built)} of that rests on evidence with no date, so the timeline cannot place it` : ''}.<br />
                        <b style={{ color: colors.peachDeep }}>{fmtMW(stats.announced - stats.builtNow)}</b> still has no verified construction.
                      </div>
                    </div>
                    <div style={card}>
                      <H note="on the selected date">Where they stood</H>
                      {LADDER.map((l, i) => {
                        const n = items.filter((x) => x._stage === i).length;
                        return (
                          <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                            <div style={{ width: 92, fontSize: 12.5, fontWeight: 600, color: STAGE_COLORS[l] }}>{l[0] + l.slice(1).toLowerCase()}</div>
                            <div style={{ flex: 1, height: 12, background: colors.lavender, borderRadius: 6 }}>
                              <div style={{ width: `${items.length ? (100 * n) / items.length : 0}%`, height: '100%', background: STAGE_COLORS[l], borderRadius: 6, transition: 'width .2s' }} />
                            </div>
                            <div style={{ width: 32, textAlign: 'right', fontSize: 13, color: colors.ink, fontVariantNumeric: 'tabular-nums' }}>{n}</div>
                          </div>
                        );
                      })}
                      <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 8 }}>{tl.undated} projects have no dated source and are left out, so these counts are lower than the Overview's.</div>
                    </div>
                  </>
                ) : (
                  <div style={card}>
                    <H note={`${replayRows.length} projects known by then`}>{revealed ? 'What happened' : 'What the score predicted'}</H>
                    <div style={{ fontSize: 13, color: colors.textMuted, margin: '-6px 0 10px', lineHeight: 1.5 }}>Hardest calls first: projects not yet under construction, closest to 50%. Projects already building or live then are listed last, because predicting them proves little.</div>
                    {revealed && pre.length > 0 && (
                      <div style={{ padding: 12, borderRadius: 14, background: colors.blueTint, fontSize: 13.5, marginBottom: 12, lineHeight: 1.55, color: colors.ink }}>
                        Of <b>{calledPhantom.length}</b> pre-construction projects called phantom risk, <b style={{ color: colors.blueDeep }}>{rightPhantom}</b> showed no verified progress ({pct(calledPhantom.length ? rightPhantom / calledPhantom.length : null)}).
                        <span style={{ color: colors.textMuted }}> No progress means none was found in public sources.</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {replayRows.slice(0, allRows ? undefined : 25).map((r) => {
                        const hit = revealed && ((r.score_fitted >= 0.5) === r.progressed);
                        return (
                          <div key={r.project_id} {...press(() => nav(`/phantom/${r.project_id}`))} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 12, cursor: 'pointer', border: `1px solid ${colors.border}`, background: colors.bgCard }}>
                            <span style={{ fontSize: 13, fontWeight: 700, width: 40, color: scoreColor(r.score_fitted), fontVariantNumeric: 'tabular-nums' }}>{pct(r.score_fitted)}</span>
                            <span style={{ flex: 1, fontSize: 13, color: colors.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                            <Chip color={STAGE_COLORS[r.stage_then]}>{r.stage_then}</Chip>
                            {revealed && <span title={r.progressed ? `now ${r.stage_now}` : 'no verified progress'} style={{ fontSize: 13, width: 16, textAlign: 'center', color: r.progressed ? colors.blueDeep : colors.peachDeep }}>{r.progressed ? '▲' : '·'}</span>}
                            {revealed && <span style={{ fontSize: 12, fontWeight: 600, color: hit ? colors.blueDeep : colors.peachDeep, width: 34 }}>{hit ? 'right' : 'miss'}</span>}
                          </div>
                        );
                      })}
                    </div>
                    {replayRows.length > 25 && <button type="button" onClick={() => setAllRows((a) => !a)} style={{ ...pill('ghost'), marginTop: 10 }}>{allRows ? 'Show the first 25' : `Show all ${replayRows.length}`}</button>}
                    {revealed && <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 8 }}>▲ reached construction or operation later · “right” means a score of 50% or more and it progressed, or under 50% and it did not.</div>}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
