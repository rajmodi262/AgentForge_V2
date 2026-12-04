/**
 * Phantom Hunter — Explore: every project on the globe, with a floating list of what is in view.
 * Click a card to fly to the project; click it again (or a bar) to open its dossier.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import RealityGlobe, { type GlobeItem } from '../components/RealityGlobe';
import { PhantomNav, Chip, Icon, Fail, card, pill, press } from '../components/phantomUi';
import { colors, radii } from '../styles/tokens';
import { matches, phantom, fmtMW, STAGE_COLORS, GRID_ORDER, type PhProject, type PowerProject, type GridPosition } from '../services/phantom';
import { ScorePill } from './PhantomHunter';

const COUNTRIES = ['India', 'Malaysia', 'Singapore', 'Indonesia'];
// grid position on the blue → peach scale (light enough for the globe, never used as text)
const GRID_FILL: Record<GridPosition, string> = {
  ENERGIZED: '#2F5FA8', AGREEMENT: '#5A8FD6', POWER_DEAL: '#8DB9F0', UNDER_CONSTRUCTION: '#B9C9EE', APPLIED: '#E7C3B4', NO_EVIDENCE: '#F5B69E',
};
const field: React.CSSProperties = { padding: '7px 12px', background: colors.bgInput, color: colors.ink, border: `1px solid ${colors.borderLight}`, borderRadius: radii.pill, fontSize: 13, fontFamily: 'inherit' };

export default function PhantomExplore() {
  const nav = useNavigate();
  const [all, setAll] = useState<PhProject[]>([]);
  const [error, setError] = useState('');
  const [country, setCountry] = useState('');
  const [find, setFind] = useState('');
  const [colorBy, setColorBy] = useState<'score' | 'grid'>('score');
  const [focus, setFocus] = useState<string | null>(null);
  const [rows, setRows] = useState(60);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => { phantom.projects('?limit=1000').then((p) => setAll(p.projects)).catch((e) => setError((e as Error).message)); }, []);
  const shown = useMemo(() => all.filter((p) => (!country || p.country === country) && matches(p, find))
    .sort((a, b) => (b.reality_mw || 0) - (a.reality_mw || 0)), [all, country, find]);
  useEffect(() => { setRows(60); list.current?.scrollTo({ top: 0 }); }, [country, find]);

  const look = colorBy === 'grid' ? {
    colorOf: (p: GlobeItem) => GRID_FILL[(p as PowerProject).grid_position || 'NO_EVIDENCE'],
    fillOf: (p: GlobeItem) => ((p as PowerProject).power?.secured ? 1 : (p as PowerProject).grid_position === 'NO_EVIDENCE' ? 0.06 : 0.45),
    detailOf: (p: GlobeItem) => (p as PowerProject).grid_label || 'no public evidence of power',
    legend: <>{GRID_ORDER.filter((k) => k !== 'APPLIED').map((k) => <span key={k} style={{ marginRight: 12, whiteSpace: 'nowrap' }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: GRID_FILL[k], marginRight: 5 }} />{k.replace(/_/g, ' ').toLowerCase()}</span>)}</>,
  } : undefined;

  const pick = (id: string) => (focus === id ? nav(`/phantom/${id}`) : setFocus(id));

  return (
    <DashboardLayout>
      <PhantomNav />
      {error && <div style={{ marginBottom: 12 }}><Fail msg={error} /></div>}
      <div style={{ position: 'relative', height: 'max(560px, calc(100vh - 124px))', borderRadius: radii.lg, overflow: 'hidden', boxShadow: card.boxShadow, background: colors.lavender }}>
        {/* the globe gets the space left of the list panel, so the panel never hides the region */}
        <div style={{ position: 'absolute', inset: 0, right: 384 }}>
        {/* mount the canvas once data is in: mounted on first paint it kept its 300×150 default size */}
        {all.length > 0
          ? <RealityGlobe projects={shown} onPick={(id) => nav(`/phantom/${id}`)} height="100%" radius={0} look={look} focusId={focus} />
          : null}
        </div>

        {/* title over the globe */}
        <div style={{ position: 'absolute', left: 60, top: 14, pointerEvents: 'none', maxWidth: 'calc(100% - 470px)' }}>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 600, fontFamily: "'Source Serif 4', Georgia, serif", color: colors.ink }}>Every project on the globe</h1>
          <div style={{ fontSize: 13.5, color: colors.textMuted, marginTop: 2 }}>Bar height is announced MW; the solid part is what the evidence supports.</div>
        </div>

        {/* floating list panel */}
        <aside aria-label="Projects in view" style={{ position: 'absolute', top: 14, right: 14, bottom: 14, width: 360, background: colors.white, borderRadius: 18, boxShadow: '0 8px 32px rgba(31,33,71,0.14)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '14px 16px 10px', borderBottom: `1px solid ${colors.border}` }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: colors.ink }}>Listed: {shown.length} of {all.length} projects</div>
            <div style={{ fontSize: 12, color: colors.textMuted }}>Set by the filters below, not by the zoom. Largest real capacity first.</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <select aria-label="Country" value={country} onChange={(e) => { setCountry(e.target.value); setFocus(null); }} style={{ ...field, flex: 1 }}>
                <option value="">All countries</option>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}
              </select>
              <div role="group" aria-label="Colour bars by" style={{ display: 'inline-flex', background: colors.bgInput, border: `1px solid ${colors.borderLight}`, borderRadius: radii.pill, padding: 2 }}>
                {([['score', 'Reality score'], ['grid', 'Grid position']] as const).map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setColorBy(k)} aria-pressed={colorBy === k}
                    style={{ padding: '5px 10px', border: 'none', borderRadius: radii.pill, cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit', color: colors.ink, background: colorBy === k ? colors.blue : 'transparent', whiteSpace: 'nowrap' }}>{label}</button>
                ))}
              </div>
            </div>
            <div style={{ fontSize: 12, color: colors.textMuted, marginTop: 6, lineHeight: 1.45 }}>
              {colorBy === 'grid' ? 'Colour = how far the power connection has got, from operating (dark blue) to no public evidence (peach).' : 'Colour = reality score: dark blue likely, peach below 45% (phantom risk).'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, ...field, marginTop: 8, padding: '6px 12px' }}>
              <span style={{ color: colors.textMuted, display: 'flex' }}><Icon name="search" size={15} /></span>
              <input aria-label="Filter projects" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name, company or place"
                style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 13, color: colors.ink, fontFamily: 'inherit' }} />
            </div>
          </div>
          <div ref={list} style={{ overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
            {!all.length && !error && <div style={{ color: colors.textMuted, fontSize: 13, padding: 6 }}>Loading projects…</div>}
            {all.length > 0 && !shown.length && <div style={{ color: colors.textMuted, fontSize: 13, padding: 6 }}>No project matches.</div>}
            {shown.slice(0, rows).map((p) => {
              const on = focus === p.id;
              return (
                <div key={p.id} {...press(() => pick(p.id))} aria-current={on || undefined} aria-expanded={on} title={on ? 'Click again to open the dossier' : 'Show on the globe'}
                  style={{ padding: '10px 12px', borderRadius: 14, cursor: 'pointer', border: `1px solid ${on ? colors.blue : colors.border}`, background: on ? colors.blueTint : colors.white }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5, color: colors.ink }}>{p.name}</div>
                    <ScorePill s={p.reality_score} />
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 12.5, color: colors.textMuted, flexWrap: 'wrap' }}>
                    <Chip color={STAGE_COLORS[p.stage_name] || colors.textMuted}>{p.stage_name}</Chip>
                    {fmtMW(p.capacity_mw)} · {p.city || p.state || p.country || '—'}{p.lat == null && ' · not on the map'}
                  </div>
                  {on && (
                    <div style={{ marginTop: 8, fontSize: 12.5, color: colors.textMuted, lineHeight: 1.5 }}>
                      {p.developer && <div>{p.developer}</div>}
                      {p.weakest_assumption && <div>Weakest assumption: {p.weakest_assumption}</div>}
                      <button type="button" onClick={(e) => { e.stopPropagation(); nav(`/phantom/${p.id}`); }} style={{ ...pill('primary'), marginTop: 8, padding: '6px 14px', fontSize: 12.5 }}>Open dossier →</button>
                    </div>
                  )}
                </div>
              );
            })}
            {shown.length > rows && <button type="button" onClick={() => setRows((n) => n + 100)} style={{ ...pill('ghost'), alignSelf: 'center' }}>Show more ({shown.length - rows} left)</button>}
          </div>
        </aside>
      </div>
    </DashboardLayout>
  );
}
