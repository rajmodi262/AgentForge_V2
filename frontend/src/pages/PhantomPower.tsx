/**
 * Phantom Hunter — Power
 *
 * The question the market argues about: how much of the pipeline has a grid position?
 * One split bar (secured vs not), the six grid positions as a clickable filter, the
 * supplier-facing signals (who has no utility named, who wants liquid cooling), and the
 * projects behind every number.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { PhantomNav, PageHead, Stat, H, Chip, card, display, Loading, Fail, press } from '../components/phantomUi';
import { GRID_FILL, GRID_TEXT } from '../components/PowerCard';
import { colors, radii } from '../styles/tokens';
import { lab, fmtMW, pct, GRID_ORDER, type GridPosition, type PowerView, type Share } from '../services/phantom';
import { ScorePill, StagePill } from './PhantomHunter';

const SIGNALS: { key: keyof PowerView['headline']; label: string; who: string; color: string }[] = [
  { key: 'no_utility_named', label: 'No power supplier named', who: 'Open door for utilities and IPPs', color: colors.peach },
  { key: 'renewable_signal', label: 'Renewable procurement mentioned', who: 'PPA, green tariff, CRESS, open access', color: colors.blue },
  { key: 'liquid_cooling_signal', label: 'Liquid cooling signalled', who: 'Direct-to-chip, immersion, rear-door', color: colors.blue },
  { key: 'btm_signal', label: 'On-site generation', who: 'Gas, fuel cells, solar, batteries, SMR', color: colors.blue },
  { key: 'low_water_signal', label: 'Low-water design', who: 'Waterless, closed loop, reclaimed water', color: colors.blue },
];

export default function PhantomPower() {
  const nav = useNavigate();
  const [country, setCountry] = useState('');
  const [view, setView] = useState<PowerView | null>(null);
  const [err, setErr] = useState('');
  const [pos, setPos] = useState<GridPosition>('AGREEMENT');

  useEffect(() => { setView(null); lab.power(country).then(setView).catch((e) => setErr(e.message)); }, [country]);

  const h = view?.headline;
  const rows = useMemo(() => view?.projects_by_position[pos] || [], [view, pos]);

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <PhantomNav />
        <PageHead kicker="Power: the grid connection decides which data centres get built" title="Who actually has power?"
          visual={
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600, color: colors.ink }}>Country
              <select value={country} onChange={(e) => setCountry(e.target.value)} style={{ background: colors.white, color: colors.ink, border: `1px solid ${colors.borderLight}`, borderRadius: radii.pill, padding: '8px 14px', fontFamily: 'inherit', fontSize: 13.5 }}>
                <option value="">All countries</option><option>India</option><option>Malaysia</option><option>Singapore</option><option>Indonesia</option>
              </select>
            </label>
          }>
          A data centre is a power project with servers attached. For every project, the checked sentences from the news are read for its grid position, power supplier, connection, cooling, and who builds and funds it. Fixed rules, no AI guessing, and every fact keeps the sentence it came from.
        </PageHead>
        {err && <Fail msg={err} />}
        {!view && !err && <Loading what="power forensics" />}

        {h && view && (
          <>
            {/* The split */}
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <h2 style={{ margin: 0, fontFamily: display, fontWeight: 600, fontSize: '1.6rem', lineHeight: 1.3, color: colors.ink, maxWidth: 640 }}>
                  Only <span style={{ color: colors.blueDeep }}>{pct(h.secured_share)}</span> of the {fmtMW(h.announced_mw)} announced has a secured grid position; {pct(h.grid.NO_EVIDENCE.mw / (h.announced_mw || 1))} has no public evidence of power at all.
                </h2>
                <div style={{ fontSize: 13, color: colors.textMuted, maxWidth: 380, lineHeight: 1.5 }}>Secured = operating, or a verified supply agreement. “No public evidence” is not proof there is no agreement, so this is a floor.</div>
              </div>
              <div role="group" aria-label="Capacity by grid position: choose one to list its projects" style={{ display: 'flex', height: 28, borderRadius: radii.pill, overflow: 'hidden', marginTop: 16, gap: 2, background: colors.lavender }}>
                {GRID_ORDER.filter((k) => h.grid[k].mw > 0).map((k) => (
                  <div key={k} {...press(() => setPos(k))} aria-pressed={pos === k} aria-label={`${view.labels[k]}: ${fmtMW(h.grid[k].mw)}, ${h.grid[k].projects} projects`} title={`${view.labels[k]} · ${fmtMW(h.grid[k].mw)} · ${h.grid[k].projects} projects`}
                    style={{ width: `${(100 * h.grid[k].mw) / h.announced_mw}%`, background: GRID_FILL[k], opacity: pos === k ? 1 : 0.6, cursor: 'pointer', transition: 'opacity .15s', outline: pos === k ? `2px solid ${colors.ink}` : undefined, outlineOffset: -2 }} />
                ))}
              </div>
              <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 8 }}>Click a part of the bar or a card to list its projects on the right below. The selected one is outlined.</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8, marginTop: 10 }}>
                {GRID_ORDER.filter((k) => h.grid[k].projects > 0).map((k) => (
                  <button key={k} onClick={() => setPos(k)} aria-pressed={pos === k}
                    style={{ textAlign: 'left', padding: '10px 14px', borderRadius: 16, cursor: 'pointer', fontFamily: 'inherit', color: colors.ink, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: 78,
                      border: `1px solid ${pos === k ? colors.blueDeep : colors.borderLight}`, background: pos === k ? colors.blueTint : colors.white }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 999, background: GRID_FILL[k], flexShrink: 0 }} />{view.labels[k]}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 16, marginTop: 5, fontVariantNumeric: 'tabular-nums' }}>{fmtMW(h.grid[k].mw)} <span style={{ color: colors.textMuted, fontSize: 12.5, fontWeight: 400 }}>· {h.grid[k].projects} projects</span></div>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
              <Stat label="Not yet operating" value={fmtMW(h.pipeline_mw)} sub="still to buy power, equipment and cooling: the market open to suppliers" />
              <Stat tone="blue" label="…with a signed grid agreement" value={fmtMW(h.pipeline_secured.mw)} sub={`${pct(h.pipeline_secured.share)} of that pipeline · ${h.pipeline_secured.projects} projects`} color={colors.blueDeep} />
              <Stat label="Projects with any power fact" value={`${h.with_any_fact} / ${h.projects}`} sub="what public news states at all" />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.5fr)', gap: 16, marginBottom: 16, alignItems: 'start' }}>
              {/* Signals */}
              <div style={card}>
                <H note="share of capacity not yet operating">{pct(h.no_utility_named.share)} of the pipeline has no named power supplier</H>
                {SIGNALS.map((s) => {
                  const v = h[s.key] as Share;
                  return (
                    <div key={s.key} style={{ marginBottom: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: colors.ink }}>
                        <span>{s.label}</span><span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtMW(v.mw)} · {pct(v.share)}</span>
                      </div>
                      <div style={{ height: 8, background: colors.lavender, borderRadius: radii.pill, margin: '5px 0 3px' }}>
                        <div style={{ width: `${Math.min(100, 100 * (v.share || 0))}%`, height: '100%', background: s.color, borderRadius: radii.pill, transition: 'width .4s ease' }} />
                      </div>
                      <div style={{ fontSize: 12.5, color: colors.textMuted }}>{s.who} · {v.projects} projects</div>
                    </div>
                  );
                })}
                <div style={{ fontSize: 12.5, color: colors.textMuted, borderTop: `1px solid ${colors.border}`, paddingTop: 10, lineHeight: 1.6 }}>
                  Projects whose news states each detail: power supplier {h.coverage.utilities}, grid voltage {h.coverage.grid_kv}, transformer size (MVA) {h.coverage.grid_mva}, substation {h.coverage.substation}, cooling {h.coverage.cooling}, contractor {h.coverage.contractors}, financier {h.coverage.financiers}.
                  These count every project whose news mentions the detail, so they are higher than the What-if counts, which include only projects the detail moves the score for.
                </div>
              </div>

              {/* Projects in the selected position */}
              <div style={card}>
                <H note={`${rows.length} shown, largest first`}><span style={{ display: 'inline-block', width: 11, height: 11, borderRadius: 999, background: GRID_FILL[pos], marginRight: 4 }} />{view.labels[pos]}</H>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 520, overflowY: 'auto', paddingRight: 4 }}>
                  {rows.length === 0 && <div style={{ color: colors.textMuted, fontSize: 13.5 }}>No projects in this position.</div>}
                  {rows.map((p) => {
                    const pw = p.power || {};
                    const conn = [pw.grid_kv && `${pw.grid_kv} kV`, pw.grid_mva && `${pw.grid_mva} MVA`, pw.substation && `${pw.substation} substation`].filter(Boolean).join(' · ');
                    return (
                      <div key={p.id} {...press(() => nav(`/phantom/${p.id}`))} style={{ padding: '12px 14px', borderRadius: 16, border: `1px solid ${colors.borderLight}`, cursor: 'pointer', background: colors.white }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                          <div style={{ fontWeight: 600, fontSize: 14, color: colors.ink }}>{p.name}</div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}><StagePill stage={p.stage_name} /><ScorePill s={p.reality_score} /></div>
                        </div>
                        <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 3 }}>{fmtMW(p.capacity_mw)} · {p.city || p.state || `${p.country}, city not stated`}</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                          {(pw.utilities || []).map((u) => <Chip key={u} color={colors.blueDeep} title="Power supplier named">Supplier: {u}</Chip>)}
                          {conn && <Chip color={colors.blueDeep} title="Grid connection">{conn}</Chip>}
                          {(pw.onsite || []).map((u) => <Chip key={u} color={colors.textMuted} title="On-site generation">{u}</Chip>)}
                          {(pw.cooling || []).slice(0, 2).map((u) => <Chip key={u} color={colors.textMuted} title="Cooling">{u}</Chip>)}
                          {(pw.renewable || []).slice(0, 2).map((u) => <Chip key={u} color={colors.blueDeep} title="Renewable procurement">{u}</Chip>)}
                          {!pw.n_facts && !pw.basis_quote && <span style={{ fontSize: 12.5, color: colors.textMuted }}>{pos === 'ENERGIZED' ? 'operating; no supplier or connection detail in the sources' : 'no power detail in the sources'}</span>}
                        </div>
                        {pw.basis_quote && <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 6, lineHeight: 1.5 }}>Based on: <i style={{ color: colors.ink }}>“{pw.basis_quote.length > 180 ? `${pw.basis_quote.slice(0, 177)}…` : pw.basis_quote}”</i></div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div style={{ fontSize: 12.5, color: colors.textMuted }}>{view.note}</div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
