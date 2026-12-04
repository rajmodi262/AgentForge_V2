/**
 * Phantom Hunter — Calibration lab
 *
 * "Does a 70% score mean 70%?" History is replayed at several cutoffs: each project is
 * scored with only the news published by then, and compared with what happened after.
 * This page shows the result without flattering it: the reliability diagram, the score
 * against three simpler rules, where it works (ruling projects out) and where it does
 * not yet (picking winners early), and how the starting probabilities were re-fitted.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { PhantomNav, Glossary, PageHead, H, Chip, card, pill, display, Loading, Fail, press } from '../components/phantomUi';
import { colors } from '../styles/tokens';
import { lab, fmtMW, pct, scoreColor, STAGE_COLORS, type Backtest, type DeveloperRow, type Evaluation } from '../services/phantom';

type Subset = 'pre' | 'all';
type Scoring = 'fitted' | 'stated';
const BUILT = new Set(['BUILDING', 'LIVE']);

function Toggle<T extends string>({ value, set, options }: { value: T; set: (v: T) => void; options: [T, string][] }) {
  return (
    <div style={{ display: 'inline-flex', gap: 4, padding: 4, background: colors.white, border: `1px solid ${colors.borderLight}`, borderRadius: 999 }}>
      {options.map(([k, label]) => (
        <button key={k} onClick={() => set(k)} aria-pressed={value === k} style={{ ...pill(value === k ? 'primary' : 'ghost'), padding: '6px 14px', border: 'none', background: value === k ? colors.blue : 'transparent', color: value === k ? colors.ink : colors.textMuted }}>{label}</button>
      ))}
    </div>
  );
}

function ReliabilityChart({ e, picked, pick }: { e: Evaluation; picked: number | null; pick: (i: number | null) => void }) {
  const S = 300, P = 38, x = (v: number) => P + v * (S - P - 12), y = (v: number) => S - P - v * (S - P - 12);
  const maxN = Math.max(1, ...e.table.map((t) => t.n));
  return (
    <svg viewBox={`0 0 ${S} ${S}`} style={{ width: '100%', maxWidth: 380, display: 'block' }} role="img" aria-label="Reliability diagram: predicted score against observed rate">
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <line x1={x(0)} x2={x(1)} y1={y(v)} y2={y(v)} stroke={colors.border} />
          <line y1={y(0)} y2={y(1)} x1={x(v)} x2={x(v)} stroke={colors.border} />
          <text x={x(0) - 6} y={y(v) + 3} textAnchor="end" fontSize="9" fill={colors.textMuted}>{Math.round(v * 100)}</text>
          <text x={x(v)} y={y(0) + 13} textAnchor="middle" fontSize="9" fill={colors.textMuted}>{Math.round(v * 100)}</text>
        </g>
      ))}
      <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke={colors.textDark} strokeDasharray="4 4" />
      <text x={x(0.99)} y={y(0.9)} textAnchor="end" fontSize="9" fill={colors.textMuted}>perfectly calibrated</text>
      <line x1={x(0)} x2={x(1)} y1={y(e.base_rate)} y2={y(e.base_rate)} stroke={colors.peach} strokeWidth={1.5} strokeDasharray="2 3" />
      <text x={x(0.99)} y={y(e.base_rate) - 4} textAnchor="end" fontSize="9" fill={colors.peachDeep}>base rate {Math.round(e.base_rate * 100)}%</text>
      <polyline fill="none" stroke={colors.blue} strokeWidth={2} points={e.table.map((t) => `${x(t.predicted)},${y(t.observed)}`).join(' ')} />
      {e.table.map((t, i) => (
        <g key={t.bucket} {...press(() => pick(picked === i ? null : i))} style={{ cursor: 'pointer' }}>
          <circle cx={x(t.predicted)} cy={y(t.observed)} r={5 + 11 * Math.sqrt(t.n / maxN)} fill={picked === i ? colors.blueDeep : colors.blue} stroke={colors.blueDeep} />
          <text x={x(t.predicted)} y={y(t.observed) + 3} textAnchor="middle" fontSize="9" fontWeight={600} fill={picked === i ? colors.white : colors.ink} style={{ pointerEvents: 'none' }}>{t.n}</text>
        </g>
      ))}
      <text x={(x(0) + x(1)) / 2} y={S - 4} textAnchor="middle" fontSize="10" fill={colors.textMuted}>predicted score (%)</text>
      <text transform={`translate(11 ${(y(0) + y(1)) / 2}) rotate(-90)`} textAnchor="middle" fontSize="9.5" fill={colors.textMuted}>progressed (%)</text>
    </svg>
  );
}

export default function PhantomCalibration() {
  const nav = useNavigate();
  const [bt, setBt] = useState<Backtest | null>(null);
  const [devs, setDevs] = useState<DeveloperRow[]>([]);
  const [err, setErr] = useState('');
  const [subset, setSubset] = useState<Subset>('pre');
  const [scoring, setScoring] = useState<Scoring>('fitted');
  const [picked, setPicked] = useState<number | null>(null);
  const [devFind, setDevFind] = useState('');
  const [devAll, setDevAll] = useState(false);

  useEffect(() => {
    lab.backtest().then(setBt).catch((e) => setErr(e.message));
    lab.developers(3).then((r) => setDevs(r.developers)).catch(() => undefined);
  }, []);
  useEffect(() => setPicked(null), [subset, scoring]);

  const e: Evaluation | null = bt ? (subset === 'pre' ? (scoring === 'fitted' ? bt.cv_pre : bt.assumed_mature_pre) : (scoring === 'fitted' ? bt.cv : bt.assumed_mature)) : null;
  const cases = useMemo(() => {
    if (!bt || picked == null || !e) return [];
    const lo = Number(e.table[picked].bucket.split('-')[0]) / 100;
    return bt.rows.filter((r) => bt.fit_cutoffs.includes(r.cutoff) && (subset === 'all' || !BUILT.has(r.stage_then)))
      .filter((r) => { const s = scoring === 'fitted' ? r.score_fitted : r.score_stated; return Math.min(4, Math.floor(s * 5)) === Math.round(lo * 5); })
      .sort((a, b) => Number(b.progressed) - Number(a.progressed));
  }, [bt, picked, e, subset, scoring]);

  if (err) return <DashboardLayout><PhantomNav /><Fail msg={err} /></DashboardLayout>;
  if (!bt || !e) return <DashboardLayout><PhantomNav /><Loading what="the backtest" /></DashboardLayout>;

  const bars: [string, number, string, string][] = [
    ['Reality score', e.brier, colors.blueDeep, scoring === 'fitted' ? 'fitted priors, scored out of sample' : 'stated priors, as first built'],
    ['Evidence layer alone', e.baselines.stage_only, colors.blue, 'the prior with no adjustments'],
    ['Flat 35% for every project', e.baselines.flat_35, colors.peach, "an analyst rule of thumb (Bernstein)"],
    ['Always the base rate', e.baselines.base_rate, colors.textDark, 'only knowable with hindsight'],
  ];
  const maxB = Math.max(...bars.map((b) => b[1]));
  const beatsBase = e.brier < e.baselines.base_rate;
  const aucWeak = e.auc_ci ? e.auc_ci[0] <= 0.5 : true;

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <PhantomNav />
        <PageHead kicker="Calibration lab" title="Was the score right?">
          History is replayed at {bt.cutoffs.length} past dates (cutoffs). At each one, every project known by then is scored using only the news published up to that date, then compared with what verified evidence shows afterwards. A project checked at three dates counts as three <b>cases</b>: {bt.pooled.n} cases from {bt.pooled.projects} projects in all.
          <div style={{ fontSize: 14, marginTop: 8, fontWeight: 600 }}>In short: across all projects the score ranks well; for projects not yet under construction it is not yet better than chance. Both results are shown below.</div>
        </PageHead>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
          <Toggle<Subset> value={subset} set={setSubset} options={[['pre', 'Not yet under construction (the fair test)'], ['all', 'All projects']]} />
          <Toggle<Scoring> value={scoring} set={setScoring} options={[['fitted', 'Fitted priors, out of sample'], ['stated', 'Stated priors']]} />
          <span style={{ fontSize: 13, color: colors.textMuted }}>{e.n} cases from {e.projects} projects · {pct(e.base_rate)} of them progressed (the base rate)</span>
        </div>
        <div style={{ fontSize: 13, color: colors.textMuted, margin: '-6px 0 16px', lineHeight: 1.55, maxWidth: 980 }}>
          <b style={{ color: colors.ink }}>Not yet under construction</b> leaves out projects already building or live at the cutoff, whose future is easy to guess: the fair test. <b style={{ color: colors.ink }}>Fitted priors, out of sample</b> scores each project with starting chances learned from the other projects only (cross-validation); <b style={{ color: colors.ink }}>stated priors</b> are the hand-set starting chances the score began with. The base rate differs by set, so each page section names its own.
        </div>

        {/* Verdict */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, marginBottom: 16 }}>
          {(() => {
            // the fair bar: how often a project in this set showed no progress anyway
            const chance = 1 - e.base_rate, lift = (e.phantom_calls.accuracy ?? 0) - chance, good = lift > 0.03;
            return (
              <div style={{ ...card, background: good ? colors.blueTint : colors.peachTint }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: good ? colors.blueDeep : colors.peachDeep }}>{good ? 'Phantom calls beat chance' : 'Phantom calls are no better than chance'}</div>
                <div style={{ fontFamily: display, fontSize: '2.1rem', fontWeight: 700, marginTop: 4, color: colors.ink }}>{pct(e.phantom_calls.accuracy)} <span style={{ fontSize: '1rem', color: colors.textMuted, fontWeight: 400 }}>vs {pct(chance)} by chance</span></div>
                <div style={{ fontSize: 13, color: colors.textMuted, lineHeight: 1.55 }}>of {e.phantom_calls.n} cases called phantom risk showed no verified progress, but {pct(chance)} of all cases in this set showed none. {good ? 'Better than calling them all phantoms.' : 'No better than calling them all phantoms.'}</div>
              </div>
            );
          })()}
          <div style={{ ...card, background: colors.peachTint }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: colors.peachDeep }}>As a forecast of winners, still unproven</div>
            <div style={{ fontFamily: display, fontSize: '2.1rem', fontWeight: 700, marginTop: 4, color: colors.ink }}>{e.likely_calls.n ? `${e.likely_calls.right} of ${e.likely_calls.n}` : 'untested'}</div>
            <div style={{ fontSize: 13, color: colors.textMuted, lineHeight: 1.55 }}>
              {e.likely_calls.n ? `cases scored ${pct(bt.bands.likely)} or more went on to progress.` : `No case in this set scored ${pct(bt.bands.likely)} or more.`}
              {subset === 'pre' && ' Too few to say high scores mean anything before ground is broken.'}
            </div>
          </div>
          <div style={{ ...card, background: aucWeak ? colors.peachTint : colors.bgCard }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: aucWeak ? colors.peachDeep : colors.blueDeep }}>{aucWeak ? 'Ranking (AUC) is no better than a coin flip' : 'Ranking (AUC) beats a coin flip'}</div>
            <div style={{ fontFamily: display, fontSize: '2.1rem', fontWeight: 700, marginTop: 4, color: colors.ink }}>{e.auc == null ? '—' : e.auc.toFixed(2)}</div>
            <div style={{ fontSize: 13, color: colors.textMuted, lineHeight: 1.55 }}>
              0.5 is a coin flip, 1.0 is perfect.{e.auc_ci && <> 95% interval {e.auc_ci[0].toFixed(2)}–{e.auc_ci[1].toFixed(2)}.</>}
              {aucWeak ? ' The interval includes a coin flip.' : ''} Ranking by the evidence rung alone: {e.auc_stage_only == null ? '—' : e.auc_stage_only.toFixed(2)}{e.auc_stage_only != null && e.auc_stage_only < 0.5 ? ' (worse than a coin flip: the rung alone says little here)' : ''}.
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.15fr)', gap: 16, marginBottom: 16 }}>
          <div style={card}>
            <H note="click a dot to see its projects">Reliability: on the dashed line, a score means what it says</H>
            <ReliabilityChart e={e} picked={picked} pick={setPicked} />
            <div style={{ fontSize: 12.5, color: colors.textMuted, lineHeight: 1.6, marginTop: 6 }}>
              Each dot is a score band; the number is how many cases. On the dashed line, a score means what it says. “Progressed” is verified construction or operation; no progress means none was found, so observed rates are a lower bound.
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={card}>
              <H note="Brier score: the average error. Shorter bar = smaller error = better">{`Error against simpler rules: the smallest is “${[...bars].sort((a, b) => a[1] - b[1])[0][0]}”`}</H>
              {bars.map(([label, v, c, note]) => (
                <div key={label} style={{ marginBottom: 11 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <span style={{ color: colors.ink }}>{label}{v === Math.min(...bars.map((b) => b[1])) && <> <Chip color={colors.blueDeep}>smallest error</Chip></>} <span style={{ color: colors.textMuted, fontSize: 12.5 }}>· {note}</span></span>
                    <span style={{ color: colors.ink, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{v.toFixed(4)}</span>
                  </div>
                  <div style={{ height: 10, background: colors.lavender, borderRadius: 5, marginTop: 4 }}><div style={{ width: `${(100 * v) / maxB}%`, height: '100%', background: c, borderRadius: 5, transition: 'width .3s' }} /></div>
                </div>
              ))}
              <div style={{ fontSize: 12.5, color: colors.textMuted, lineHeight: 1.6 }}>
                {e.brier < e.baselines.flat_35 ? 'Beats a flat 35% and ' : 'Does not beat a flat 35% and '}
                {e.brier < e.baselines.stage_only ? 'the evidence layer alone' : 'does not beat the evidence layer alone'}
                {beatsBase ? ', and beats the hindsight base rate.' : ' — but not the base rate, a number nobody has in advance.'}
                {e.brier_ci && <span style={{ color: colors.textMuted }}> 95% interval {e.brier_ci[0].toFixed(3)}–{e.brier_ci[1].toFixed(3)}.</span>}
              </div>
            </div>
            <div style={card}>
              <H note={picked == null ? 'pick a dot on the chart' : `${cases.length} cases`}>{picked == null ? 'Projects in a score band' : `Scored ${e.table[picked].bucket}`}</H>
              {picked == null && <div style={{ color: colors.textMuted, fontSize: 13.5 }}>Click any dot to list the projects behind it, and whether each one progressed.</div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 230, overflowY: 'auto' }}>
                {cases.map((r) => (
                  <div key={r.project_id + r.cutoff} {...press(() => nav(`/phantom/${r.project_id}`))} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, cursor: 'pointer', padding: '6px 0', borderBottom: `1px solid ${colors.border}` }}>
                    <span style={{ color: r.progressed ? colors.blueDeep : colors.peachDeep, width: 14 }}>{r.progressed ? '▲' : '·'}</span>
                    <span style={{ flex: 1, color: colors.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                    <span style={{ fontSize: 12, color: colors.textMuted, fontVariantNumeric: 'tabular-nums' }}>{r.cutoff.slice(0, 7)}</span>
                    <Chip color={STAGE_COLORS[r.stage_then]}>{r.stage_then}</Chip>
                    <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: scoreColor(scoring === 'fitted' ? r.score_fitted : r.score_stated), width: 34, textAlign: 'right' }}>{pct(scoring === 'fitted' ? r.score_fitted : r.score_stated)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Re-fit */}
        <div style={{ ...card, marginBottom: 16 }}>
          <H note={`fitted on ${bt.fit_cases.n} cases from ${bt.fit_cases.projects} projects, cutoffs with ${bt.mature_years}+ years of follow-up`}>What the outcomes did to the starting probabilities</H>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            {bt.fitted_priors.map((f) => {
              const moved = Math.abs(f.fitted - f.assumed) >= 0.02;
              return (
                <div key={f.layer} style={{ padding: 12, borderRadius: 16, background: moved ? colors.peachTint : colors.bgCardHover, border: `1px solid ${moved ? colors.peach : colors.border}` }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: STAGE_COLORS[f.layer] }}>{f.layer[0] + f.layer.slice(1).toLowerCase()}</div>
                  <div style={{ fontFamily: display, fontSize: '1.5rem', fontWeight: 700, marginTop: 4, color: colors.ink }}>
                    <span style={{ color: colors.textMuted, fontSize: '1rem', fontWeight: 400, textDecoration: moved ? 'line-through' : 'none' }}>{pct(f.assumed)}</span>
                    {moved && <> → {pct(f.fitted, f.fitted < 0.3 ? 1 : 0)}</>}
                  </div>
                  <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 3 }}>{f.n ? `${f.progressed} of ${f.n} cases progressed${f.n < 10 ? ' (too few to trust)' : ''}` : 'no back-tested cases yet'}{!moved && f.fitted !== f.assumed ? ` · fitted ${pct(f.fitted, 1)}, same when rounded` : ''}</div>
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 10, lineHeight: 1.6 }}>
            Fitted = (progressed + {bt.shrink} × stated) / (cases + {bt.shrink}), kept rising with the ladder. A layer needs about {bt.shrink} real cases before the data outweighs the assumption, so the well-populated ANNOUNCED layer moved and the thin ones barely did. These count back-tested cases at past dates, not today's projects, so they differ from the What-if counts.
          </div>
        </div>

        {/* Developers */}
        <div style={card}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <H note="developers with 3+ projects">Developer track records</H>
            <input aria-label="Filter developers" value={devFind} onChange={(ev) => setDevFind(ev.target.value)} placeholder="Find a developer" style={{ marginLeft: 'auto', padding: '6px 12px', borderRadius: 999, border: `1px solid ${colors.borderLight}`, background: colors.bgInput, fontFamily: 'inherit', fontSize: 13, color: colors.ink }} />
          </div>
          <div style={{ fontSize: 12.5, color: colors.textMuted, margin: '-4px 0 8px', lineHeight: 1.55 }}>
            <b>Judged</b>: projects first reported at least 24 months ago, old enough to tell. <b>Build rate</b>: share of those now building or live (blue 70%+, grey 45 to 70%, peach under 45%; “too few” under 3 judged). <b>Months to ground</b>: median months from first report to verified construction.
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ color: colors.textMuted, fontSize: 12.5, textAlign: 'left' }}>
                  {['Developer', 'Projects', 'Announced', 'Live', 'Building', 'Judged', 'Build rate', 'Months to ground', 'Secured grid'].map((h) => <th key={h} style={{ padding: '6px 8px', fontWeight: 600, borderBottom: `1px solid ${colors.borderLight}` }}>{h}</th>)}
                </tr>
              </thead>
              <tbody style={{ color: colors.ink, fontVariantNumeric: 'tabular-nums' }}>
                {devs.filter((d) => d.developer.toLowerCase().includes(devFind.toLowerCase())).slice(0, devAll || devFind ? undefined : 12).map((d) => (
                  <tr key={d.developer} style={{ borderBottom: `1px solid ${colors.border}` }}>
                    <td style={{ padding: 8, fontWeight: 600 }}>{d.developer} <span style={{ color: colors.textMuted, fontWeight: 400, fontSize: 12 }}>{d.countries}</span></td>
                    <td style={{ padding: 8 }}>{d.projects}</td>
                    <td style={{ padding: 8 }}>{d.announced_mw ? fmtMW(d.announced_mw) : <span style={{ color: colors.textMuted }}>size not stated</span>}</td>
                    <td style={{ padding: 8, color: colors.blueDeep }}>{d.live || '—'}</td>
                    <td style={{ padding: 8, color: colors.blueDeep }}>{d.building || '—'}</td>
                    <td style={{ padding: 8, color: colors.textMuted }}>{d.judged ? `${d.built_of_judged} / ${d.judged}` : '—'}</td>
                    <td style={{ padding: 8 }}>
                      {d.build_rate == null ? <span style={{ color: colors.textMuted }}>too few</span> : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: 70, height: 8, background: colors.lavender, borderRadius: 4 }}><div style={{ width: `${100 * d.build_rate}%`, height: '100%', borderRadius: 4, background: scoreColor(d.build_rate) }} /></div>
                          <span style={{ color: scoreColor(d.build_rate) }}>{pct(d.build_rate)}</span>
                        </div>
                      )}
                    </td>
                    <td style={{ padding: 8, color: colors.textMuted }}>{d.months_to_ground == null ? '—' : Math.round(d.months_to_ground)}</td>
                    <td style={{ padding: 8, color: colors.textMuted }}>{d.secured_mw ? fmtMW(d.secured_mw) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!devFind && devs.length > 12 && <button type="button" onClick={() => setDevAll((a) => !a)} style={{ ...pill('ghost'), marginTop: 10 }}>{devAll ? 'Show the first 12' : `Show all ${devs.length} developers`}</button>}
          <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 10, lineHeight: 1.6 }}>
            The track record is shown, not used in the score: when “has built two or more other projects” was tried as an adjustment, only 6 back-tested cases could test it (4 progressed). Encouraging, and far too few to set a weight on.
          </div>
        </div>
        <div style={{ ...card, marginTop: 16 }}><H>Glossary</H><Glossary /></div>
      </div>
    </DashboardLayout>
  );
}
