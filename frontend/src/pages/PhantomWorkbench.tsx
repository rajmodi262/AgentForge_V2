/**
 * Phantom Hunter — Workbench
 *
 * Two jobs a person does with the tracker:
 *   Score a list   paste or upload anyone's project list; each row is matched to a tracked
 *                  project and gets its reality score, grid position and weakest assumption.
 *   Review merges  pairs the resolver kept apart because it was unsure. A person decides;
 *                  the decision is stored and applied on every rebuild.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { PhantomNav, PageHead, Stat, H, Chip, card, pill, mono } from '../components/phantomUi';
import { colors, radii } from '../styles/tokens';
import { bench, fmtMW, pct, scoreColor, GRID_COLORS, type ImportResult, type MergeCandidate } from '../services/phantom';

const SAMPLE = `name,developer,city,capacity_mw
KUL2,Vantage Data Centers,Cyberjaya,256
JHB1,AirTrunk,Johor,150
Chandanvelly campus,CtrlS,Hyderabad,600
Mega campus,Unknown Developer,Nagpur,500`;

function ImportPanel() {
  const nav = useNavigate();
  const [csv, setCsv] = useState(SAMPLE);
  const [res, setRes] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const out = useRef<HTMLDivElement>(null);
  const run = async () => {
    setBusy(true); setErr('');
    try { setRes(await bench.importCsv(csv)); setTimeout(() => out.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const file = (f?: File) => f && f.text().then(setCsv);
  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <H note="columns: name, developer, city or location, country, MW, in any order; extra columns are ignored">Score a project list</H>
      <div style={{ fontSize: 13, color: colors.textMuted, margin: '-6px 0 8px' }}>{csv === SAMPLE ? 'This is an example list. Replace it with your own, or press the button to see how it works.' : 'Your list. Each row is matched to a project we track; nothing is saved.'}</div>
      <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={6} aria-label="CSV to score" spellCheck={false}
        style={{ width: '100%', boxSizing: 'border-box', fontFamily: mono, fontSize: 12.5, padding: 10, background: colors.bgInput, color: colors.ink, border: `1px solid ${colors.borderLight}`, borderRadius: radii.md, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
        <button onClick={run} disabled={busy} style={{ ...pill('primary'), cursor: busy ? 'wait' : 'pointer' }}>{busy ? 'Matching…' : 'Score this list'}</button>
        <label style={{ ...pill(), cursor: 'pointer' }}>Or upload a CSV<input type="file" accept=".csv,text/csv" onChange={(e) => file(e.target.files?.[0])} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} /></label>
        {err && <span role="alert" style={{ color: colors.peachDeep, fontSize: 13.5 }}>The list could not be scored: {err}</span>}
      </div>
      {res && (
        <div ref={out} style={{ scrollMarginTop: 12 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '16px 0 10px' }}>
            <Stat label="Rows matched" value={`${res.summary.matched} / ${res.summary.rows}`} sub="to a project we track" tone="blue" />
            <Stat label="Announced in your list" value={fmtMW(res.summary.announced_mw)} sub={`${fmtMW(res.summary.matched_mw)} of it matched`} />
            <Stat label="Reality-weighted (matched)" value={fmtMW(res.summary.reality_mw)} sub={res.summary.matched_mw ? `${pct(res.summary.reality_mw / res.summary.matched_mw)} of matched capacity` : 'nothing matched'} color={colors.blueDeep} />
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr style={{ color: colors.textMuted, fontSize: 12.5, textAlign: 'left' }}>
                {['Row', 'Your project', 'Matched to', 'Reality', 'Grid', 'Weakest assumption'].map((h) => <th key={h} style={{ padding: '6px 8px', fontWeight: 600, borderBottom: `1px solid ${colors.borderLight}` }}>{h}</th>)}
              </tr></thead>
              <tbody style={{ color: colors.ink }}>
                {res.rows.map((r) => (
                  <tr key={r.row} style={{ borderBottom: `1px solid ${colors.border}`, cursor: r.project_id ? 'pointer' : 'default' }} onClick={() => r.project_id && nav(`/phantom/${r.project_id}`)}>
                    <td style={{ padding: 8, color: colors.textMuted, fontVariantNumeric: 'tabular-nums' }}>{r.row}</td>
                    <td style={{ padding: 8 }}><b>{r.name}</b><div style={{ fontSize: 12, color: colors.textMuted }}>{[r.developer, r.city, r.capacity_mw && fmtMW(r.capacity_mw)].filter(Boolean).join(' · ')}</div></td>
                    <td style={{ padding: 8 }}>{r.matched ? <>{r.project}<div style={{ fontSize: 12, color: colors.textMuted }}>{pct(r.confidence)} alike · {r.why.join('; ')}</div></> : <span style={{ color: colors.textMuted }}>not tracked{r.in_scope === false ? ' (outside the tracked countries)' : ''}</span>}</td>
                    <td style={{ padding: 8, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: r.matched ? scoreColor(r.reality_score || 0) : colors.textMuted }}>{r.matched ? pct(r.reality_score) : '—'}</td>
                    <td style={{ padding: 8 }}>{r.grid_position ? <Chip color={GRID_COLORS[r.grid_position]}>{r.grid_position.replace(/_/g, ' ').toLowerCase()}</Chip> : '—'}</td>
                    <td style={{ padding: 8, fontSize: 12.5, color: colors.textMuted, maxWidth: 340 }}>{r.weakest_assumption || (r.matched ? '' : 'We have no public evidence for this row. A hunt or an investigation is the next step.')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function Side({ p }: { p: MergeCandidate['a'] }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 600, fontSize: 14, color: colors.ink }}>{p.name}</div>
      <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 2 }}>{[p.developer, p.city, fmtMW(p.capacity_mw)].filter(Boolean).join(' · ')}</div>
      <div style={{ fontSize: 12, color: colors.textMuted }}>{p.n_sources} source{p.n_sources === 1 ? '' : 's'} · {p.first_seen ? `first reported ${p.first_seen}` : 'first report date unknown'} · <span style={{ color: scoreColor(p.reality_score) }}>{pct(p.reality_score)}</span></div>
    </div>
  );
}

function MergePanel() {
  const [data, setData] = useState<Awaited<ReturnType<typeof bench.candidates>> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [shown, setShown] = useState(10);
  const load = () => bench.candidates().then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const decide = async (c: MergeCandidate, d: 'merge' | 'distinct') => {
    if (!window.confirm(`${d === 'merge' ? 'Merge' : 'Keep apart'} “${c.a.name}” and “${c.b.name}”? This changes the tracker for everyone and rebuilds the project list.`)) return;
    setBusy(c.a.anchor + c.b.anchor);
    try { await bench.decide(c.a.anchor, c.b.anchor, d); await load(); } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  };
  return (
    <div style={card}>
      <H note="possible duplicates: two rows that may be one project">Merge review</H>
      <div style={{ fontSize: 13, color: colors.textMuted, margin: '-6px 0 10px', lineHeight: 1.55 }}>
        The <b>resolver</b> is the step that groups news mentions into projects. Clear duplicates (same developer, place and size) are merged by fixed rules automatically; the pairs below are the ones it was unsure about, so a person decides. A decision changes the tracker for everyone; to reverse one, ask the team, since decisions are stored and re-applied on every rebuild.
      </div>
      {err && <div role="alert" style={{ color: colors.peachDeep, fontSize: 13.5, marginBottom: 8 }}>The merge list could not be loaded or saved: {err}</div>}
      {!data && !err && <div style={{ color: colors.textMuted, fontSize: 13 }}>Loading candidates…</div>}
      {data && (
        <>
          <div style={{ fontSize: 13, color: colors.textMuted, marginBottom: 12 }}>
            {data.candidates.length} undecided pairs. The {data.candidates.filter((c) => c.score >= 0.8).length} most alike may count <b style={{ color: colors.peachDeep }}>{fmtMW(data.double_counted_mw)}</b> twice. {data.decided.length} decided so far. {data.note}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.candidates.slice(0, shown).map((c, i) => {
              const key = c.a.anchor + c.b.anchor;
              return (
                <div key={key}>
                {(i === 0 || (data.candidates[i - 1].score >= 0.8) !== (c.score >= 0.8)) && <div style={{ fontSize: 13, fontWeight: 600, color: colors.ink, margin: '6px 0 6px' }}>{c.score >= 0.8 ? 'Very alike (80% or more)' : 'Possibly the same'}</div>}
                <div style={{ border: `1px solid ${c.score >= 0.8 ? colors.peach : colors.border}`, background: c.score >= 0.8 ? colors.peachTint : colors.bgCard, borderRadius: 16, padding: 14 }}>
                  <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Side p={c.a} />
                    <div style={{ fontSize: 14, fontWeight: 700, color: c.score >= 0.8 ? colors.peachDeep : colors.textMuted, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{pct(c.score)}<br /><span style={{ fontSize: 11.5, fontWeight: 400, color: colors.textMuted }}>alike</span></div>
                    <Side p={c.b} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>{c.reasons.map((r) => <Chip key={r} color={c.kind === 'cross_developer' && r.startsWith('different') ? colors.peachDeep : colors.textMuted}>{r}</Chip>)}</div>
                    <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
                      <button disabled={!!busy} onClick={() => decide(c, 'merge')} style={{ ...pill('primary'), padding: '6px 14px', cursor: busy ? 'wait' : 'pointer' }}>{busy === key ? 'Rebuilding…' : 'Same project'}</button>
                      <button disabled={!!busy} onClick={() => decide(c, 'distinct')} style={{ ...pill(), padding: '6px 14px', cursor: busy ? 'wait' : 'pointer' }}>Different</button>
                    </div>
                  </div>
                </div>
                </div>
              );
            })}
          </div>
          {data.candidates.length > shown && <button type="button" onClick={() => setShown((n) => n + 20)} style={{ ...pill('ghost'), marginTop: 12 }}>Show 20 more ({data.candidates.length - shown} left)</button>}
        </>
      )}
    </div>
  );
}

export default function PhantomWorkbench() {
  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <PhantomNav />
        <PageHead kicker="Workbench" title="Bring your list. Settle the doubts.">
          Paste any project list to see which rows are real, or decide whether two rows are one project. Merge decisions are stored and applied on every rebuild; nothing is guessed.
        </PageHead>
        <ImportPanel />
        <MergePanel />
      </div>
    </DashboardLayout>
  );
}
