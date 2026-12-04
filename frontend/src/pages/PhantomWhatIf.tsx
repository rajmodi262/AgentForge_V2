/**
 * Phantom Hunter — What-if
 *
 * The score is six starting probabilities and ten named adjustments. Nothing is hidden,
 * so nothing stops you moving them: every slider re-scores all projects in the browser
 * with the scorer's own formula —
 *
 *     score = sigmoid( logit(prior[layer]) + Σ weights[adjustment] )
 *
 * — and the page shows how the headline number and individual projects move.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { PhantomNav, PageHead, Stat, H, Slider, card, pill, Loading, Fail, press } from '../components/phantomUi';
import { colors } from '../styles/tokens';
import { lab, fmtMW, pct, scoreColor, STAGE_COLORS, type ModelProject, type ScoreModel } from '../services/phantom';

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clampP = (p: number) => Math.min(0.995, Math.max(0.005, p));

function rescore(p: ModelProject, priors: number[], weights: Record<string, number>): number {
  if (p.cancelled) return 0.03;
  return sigmoid(logit(clampP(priors[p.stage])) + p.terms.reduce((a, t) => a + (weights[t] || 0), 0));
}

type Mover = ModelProject & { score: number; now: number; dmw: number };
function Movers({ r, nav }: { r: { movers: Mover[] }; nav: (to: string) => void }) {
  return (
    <div style={card}>
      <H note="updates as you move a slider: the biggest change in reality-weighted MW">Projects that move most</H>
      {r.movers.length === 0 && <div style={{ color: colors.textMuted, fontSize: 13.5 }}>Nothing has moved yet. Try the “Sceptic” preset, or drag ANNOUNCED.</div>}
      {r.movers.map((p) => (
        <div key={p.id} {...press(() => nav(`/phantom/${p.id}`))} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: `1px solid ${colors.border}`, cursor: 'pointer', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ flex: 1, color: colors.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
          <span style={{ color: colors.textMuted }}>{fmtMW(p.capacity_mw)}</span>
          <span style={{ fontWeight: 600, color: scoreColor(p.score), width: 36, textAlign: 'right' }}>{pct(p.score)}</span>
          <span style={{ color: colors.textMuted }}>→</span>
          <span style={{ fontWeight: 600, color: scoreColor(p.now), width: 36 }}>{pct(p.now)}</span>
          <span style={{ fontWeight: 600, width: 78, textAlign: 'right', color: p.dmw > 0 ? colors.blueDeep : colors.peachDeep }}>{p.dmw > 0 ? '+' : '−'}{fmtMW(Math.abs(p.dmw))}</span>
        </div>
      ))}
    </div>
  );
}

export default function PhantomWhatIf() {
  const nav = useNavigate();
  const [m, setM] = useState<ScoreModel | null>(null);
  const [err, setErr] = useState('');
  const [priors, setPriors] = useState<number[]>([]);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [preset, setPreset] = useState('Fitted (current)');

  useEffect(() => { lab.model().then((x) => { setM(x); setPriors(x.priors.active); setWeights(x.weights); }).catch((e) => setErr(e.message)); }, []);

  const r = useMemo(() => {
    if (!m || !priors.length) return null;
    // the baseline is recomputed too (stored scores are rounded), so "no change" reads exactly zero
    const rows = m.projects.map((p) => ({ ...p, score: rescore(p, m.priors.active, m.weights), now: rescore(p, priors, weights) }));
    const capped = rows.filter((p) => p.capacity_mw);
    const sum = (f: (p: typeof rows[number]) => number) => capped.reduce((a, p) => a + f(p), 0);
    const announced = sum((p) => p.capacity_mw!);
    const base = sum((p) => p.capacity_mw! * p.score), now = sum((p) => p.capacity_mw! * p.now);
    const byStage = m.layers.map((l, i) => {
      const ps = capped.filter((p) => p.stage === i);
      return { layer: l, n: rows.filter((p) => p.stage === i).length, announced: ps.reduce((a, p) => a + p.capacity_mw!, 0), base: ps.reduce((a, p) => a + p.capacity_mw! * p.score, 0), now: ps.reduce((a, p) => a + p.capacity_mw! * p.now, 0) };
    });
    const movers = capped.map((p) => ({ ...p, dmw: p.capacity_mw! * (p.now - p.score) })).filter((p) => Math.abs(p.dmw) >= 0.5).sort((a, b) => Math.abs(b.dmw) - Math.abs(a.dmw)).slice(0, 12);
    const bands = (f: (p: typeof rows[number]) => number) => ({ likely: rows.filter((p) => f(p) >= 0.7).length, risk: rows.filter((p) => f(p) >= 0.45 && f(p) < 0.7).length, phantom: rows.filter((p) => f(p) < 0.45).length });
    return { announced, base, now, byStage, movers, was: bands((p) => p.score), is: bands((p) => p.now) };
  }, [m, priors, weights]);

  if (err) return <DashboardLayout><PhantomNav /><Fail msg={err} /></DashboardLayout>;
  if (!m || !r) return <DashboardLayout><PhantomNav /><Loading what="the scoring model" /></DashboardLayout>;

  const pick = (label: string, fn: () => void) => { fn(); setPreset(label); };
  const changed = priors.some((p, i) => Math.abs(p - m.priors.active[i]) > 1e-9) || Object.keys(weights).some((k) => Math.abs(weights[k] - m.weights[k]) > 1e-9);
  const delta = r.now - r.base;
  const maxStage = Math.max(1, ...r.byStage.map((s) => s.announced));
  const presets: [string, () => void][] = [
    ['Fitted (current)', () => { setPriors(m.priors.active); setWeights(m.weights); }],
    ['Stated assumptions', () => { setPriors(m.priors.stated); setWeights(m.weights); }],
    ['Analyst rule: flat 35%', () => { setPriors(m.layers.map((_, i) => (i >= 4 ? m.priors.active[i] : 0.35))); setWeights(Object.fromEntries(Object.keys(m.weights).map((k) => [k, 0]))); }],
    ['Sceptic', () => { setPriors(m.priors.active.map((p, i) => (i < 4 ? p * 0.6 : p))); setWeights({ ...m.weights, single_source: -0.8, gone_quiet: -1.0, target_passed: -1.0 }); }],
    ['Optimist', () => { setPriors(m.priors.active.map((p, i) => (i < 4 ? Math.min(0.9, p * 1.6) : p))); setWeights({ ...m.weights, single_source: 0, headline_only: 0 }); }],
  ];

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <PhantomNav />
        <PageHead kicker="What-if" title="Argue with the model">
          The score is six starting probabilities and ten named adjustments, added on a log-odds scale (a push moves a 50% project more than a 95% one). Move any of them and all {m.projects.length} projects are re-scored here, instantly, with the scorer's own formula.
          {m.calibration && <> The starting probabilities currently in use were fitted on {m.calibration.cases} back-tested cases (a project checked at several past dates counts once per date) from {m.calibration.projects} projects.</>}
          <div style={{ fontSize: 13.5, marginTop: 8, fontWeight: 600 }}>Nothing here is saved or changes the tracker. “Reset” puts everything back.</div>
        </PageHead>

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
          <Stat label="Announced" value={fmtMW(r.announced)} sub="does not move" />
          <Stat label="Reality-weighted, your settings" value={fmtMW(r.now)} sub={`${pct(r.now / r.announced)} of announced`} color={delta < -1 ? colors.peachDeep : colors.blueDeep} tone={delta < -1 ? 'peach' : 'blue'} />
          <Stat label="Change from the current model" value={`${delta >= 0 ? '+' : '−'}${fmtMW(Math.abs(delta))}`} sub={changed ? `was ${fmtMW(r.base)} (${pct(r.base / r.announced)})` : 'move a slider or pick a preset'} color={Math.abs(delta) < 1 ? colors.textMuted : delta > 0 ? colors.blueDeep : colors.peachDeep} />
          <Stat label="Likely (70%+) · at risk · phantom (under 45%)" value={`${r.is.likely} · ${r.is.risk} · ${r.is.phantom}`} sub={`was ${r.was.likely} · ${r.was.risk} · ${r.was.phantom}`} />
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: colors.textMuted }}>Presets</span>
          {presets.map(([label, fn]) => (
            <button key={label} onClick={() => pick(label, fn)} aria-pressed={preset === label} style={pill(preset === label ? 'primary' : undefined)}
              title={label.startsWith('Analyst') ? 'A rule of thumb from sell-side analysts (Bernstein): about a third of announced capacity gets built, so every project not yet building gets 35%' : undefined}>{label}</button>
          ))}
          <button type="button" onClick={() => pick('Fitted (current)', presets[0][1])} disabled={!changed} style={{ ...pill('accent'), marginLeft: 'auto', opacity: changed ? 1 : 0.45, cursor: changed ? 'pointer' : 'default' }}>Reset</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr)', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={card}>
              <H note="chance a project at this layer reaches construction">Starting probability by evidence layer</H>
              {m.layers.map((l, i) => (
                <Slider key={l} label={l} value={priors[i]} base={m.priors.active[i]} min={0.01} max={0.99} step={0.01} format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => { setPreset(''); setPriors((ps) => ps.map((x, j) => (j === i ? v : x))); }} />
              ))}
              <div style={{ fontSize: 12.5, color: colors.textMuted, lineHeight: 1.6 }}>
                Stated assumptions: {m.priors.stated.map((p) => `${Math.round(p * 100)}%`).join(' · ')}.{m.priors.fitted && <> Fitted from outcomes: {m.priors.fitted.map((p) => `${(p * 100).toFixed(p < 0.3 ? 1 : 0)}%`).join(' · ')}.</>}
              </div>
            </div>
            <div style={card}>
              <H note="log-odds; negative lowers the score">Adjustments</H>
              {Object.keys(m.weights).map((k) => [k, m.projects.filter((p) => p.terms.includes(k)).length] as const).filter(([, n]) => n > 0).map(([k, n]) => (
                <Slider key={k} label={`${m.weight_labels[k] || k} · ${n} project${n === 1 ? '' : 's'}`} value={weights[k]} base={m.weights[k]} min={-1.5} max={1.5} step={0.05}
                  format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`} onChange={(v) => { setPreset(''); setWeights((w) => ({ ...w, [k]: v })); }} />
              ))}
              {Object.keys(m.weights).some((k) => !m.projects.some((p) => p.terms.includes(k))) && <div style={{ fontSize: 12.5, color: colors.textMuted }}>Adjustments that apply to no project today are hidden.</div>}
              <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 6, lineHeight: 1.55 }}>
                The counts are projects the adjustment moves today, so they differ from other pages: “Gone quiet” starts at 18 months without news (the Overview warns from 12), “Named power partner” counts only projects not yet at the Power rung (the Power page counts every project whose news names a supplier), and “Financing secured” needs a verified quote.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Movers r={r} nav={nav} />
            <div style={card}>
              <H note="pale = announced · dark line = current model · filled = your settings">Reality-weighted capacity by evidence layer</H>
              {r.byStage.map((s) => (
                <div key={s.layer} style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ fontWeight: 600, color: STAGE_COLORS[s.layer] }}>{s.layer[0] + s.layer.slice(1).toLowerCase()} <span style={{ color: colors.textMuted, fontWeight: 400 }}>· {s.n}</span></span>
                    <span style={{ color: colors.ink }}>{fmtMW(s.now)} <span style={{ color: colors.textMuted }}>/ {fmtMW(s.announced)}</span></span>
                  </div>
                  <div style={{ position: 'relative', height: 14, marginTop: 4, width: `${Math.max(2, (100 * s.announced) / maxStage)}%`, background: colors.lavender, borderRadius: 7 }}>
                    <div style={{ position: 'absolute', inset: 0, width: `${s.announced ? (100 * s.now) / s.announced : 0}%`, background: Math.abs(s.now - s.base) >= 0.5 ? colors.peach : colors.blue, borderRadius: 7, transition: 'width .12s linear' }} />
                    <div title="current model" style={{ position: 'absolute', top: -3, bottom: -3, left: `${s.announced ? (100 * s.base) / s.announced : 0}%`, width: 2, background: colors.ink }} />
                  </div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 13, color: colors.textMuted, lineHeight: 1.6 }}>
              To see which settings the evidence supports, open the Calibration lab: it replays history and scores each choice against what happened.
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
