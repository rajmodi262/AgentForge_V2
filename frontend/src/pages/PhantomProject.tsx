/**
 * Phantom Hunter — project dossier
 *
 * Header (score gauge, verdict, reality-weighted MW), the weakest assumption, then tabs:
 * the evidence ladder and every verified quote, power, the score term by term with anomalies,
 * the Investigator, the Bull vs Bear debate, who to call, and the verifier's verdict on every claim.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { colors, radii } from '../styles/tokens';
import { phantom, fmtMW, scoreColor, STAGE_COLORS, type ProjectDetail } from '../services/phantom';
import { ScorePill, StagePill } from './PhantomHunter';
import { PhantomNav, card, display, H, Chip, Icon, pill, Loading } from '../components/phantomUi';
import PowerCard from '../components/PowerCard';
import InvestigatorCard from '../components/InvestigatorCard';
import Feedback from '../components/Feedback';

function Gauge({ s }: { s: number }) {
  const c = scoreColor(s), a = Math.PI * s;
  const x = 60 - 50 * Math.cos(a), y = 60 - 50 * Math.sin(a);
  return (
    <svg width="132" height="80" viewBox="0 0 120 72" role="img" aria-label={`Reality score ${Math.round(s * 100)}%`}>
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke={colors.lavender} strokeWidth="10" strokeLinecap="round" />
      <path d={`M10 60 A50 50 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke={c} strokeWidth="10" strokeLinecap="round" />
      <text x="60" y="58" textAnchor="middle" fill={c} fontSize="22" fontWeight="700" fontFamily="Inter, sans-serif">{Math.round(s * 100)}%</text>
    </svg>
  );
}

/** The verdict in plain words, from the score band and the highest verified rung. */
const isLive = (p: ProjectDetail) => p.ladder.some((l) => l.layer === 'LIVE' && l.verified);
function verdict(p: ProjectDetail) {
  const src = `${p.n_sources} publisher${p.n_sources === 1 ? '' : 's'}`;
  if (isLive(p)) return `Already operating (at least one phase), confirmed by ${src}.`;
  const top = [...p.ladder].reverse().find((l) => l.verified)?.layer;
  const band = p.reality_score >= 0.7 ? 'Likely to be built' : p.reality_score >= 0.45 ? 'Uncertain' : 'Phantom risk';
  const rung = top && top !== 'ANNOUNCED' ? `verified up to ${top.toLowerCase()}` : 'nothing verified beyond the announcement';
  return `${band}: ${rung}, from ${src}.`;
}
const BASIS: Record<string, string> = { facility: 'this building', campus: 'whole campus', IT: 'IT load: power for the servers', it: 'IT load: power for the servers', grid: 'grid connection' };

const TABS = ['Evidence', 'Power', 'Why this score', 'Investigator', 'Bull vs Bear', 'Who to call', 'Claim checks'] as const;
type Tab = typeof TABS[number];
const CLAIM_NAMES: Record<string, string> = { project_name: 'name', developer: 'developer', capacity_mw: 'size (MW)', city: 'city', state: 'state', country: 'country', target_year: 'target year', power_partner: 'power partner', power_source: 'power source', cooling: 'cooling', stage: 'stage' };
const claimName = (k: string) => CLAIM_NAMES[k] ?? k.replace(/_/g, ' ');
const mutedSmall: React.CSSProperties = { color: colors.textMuted, fontSize: 13.5, lineHeight: 1.55 };

export default function PhantomProject() {
  const { id } = useParams();
  const nav = useNavigate();
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [err, setErr] = useState('');
  const [debating, setDebating] = useState(false);
  const [tab, setTab] = useState<Tab>('Evidence');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => { if (id) phantom.project(id).then(setP).catch((e) => setErr(e.message)); }, [id]);

  const runDebate = async (refresh = false) => {
    if (!id) return;
    setDebating(true);
    try { const d = await phantom.debate(id, refresh); setP((x) => (x ? { ...x, debate: d } : x)); } catch (e) { setErr((e as Error).message); }
    setDebating(false);
  };

  if (err) {
    // A bad or outdated link gets a 404 or 422 from the API; say so in plain words instead of the validator's text.
    const missing = /not found|valid uuid|HTTP 4(04|22)/i.test(err);
    return (
      <DashboardLayout><PhantomNav />
        <div style={{ ...card, maxWidth: 560 }}>
          <H>{missing ? 'No project at this link' : 'This project could not be opened'}</H>
          <div style={mutedSmall}>{missing ? 'The link may be incomplete, or the project was merged into another one.' : err}</div>
          <button onClick={() => nav('/phantom')} style={{ ...pill('primary'), marginTop: 14 }}><Icon name="back" size={15} />All projects</button>
        </div>
      </DashboardLayout>
    );
  }
  if (!p) return <DashboardLayout><PhantomNav /><Loading what="dossier" /></DashboardLayout>;

  const evId = (i: number) => `E${i + 1}`;
  const v = p.debate?.verdict;
  const vTone = v === 'LIKELY BUILT' ? { bg: colors.blueTint, fg: colors.blueDeep } : v === 'LIKELY PHANTOM' ? { bg: colors.peachTint, fg: colors.peachDeep } : { bg: colors.bgInput, fg: colors.textMuted };

  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (n == null) return;
    e.preventDefault();
    const j = (n + TABS.length) % TABS.length;
    setTab(TABS[j]); tabRefs.current[j]?.focus();
  };
  // One card per quote: the same sentence often backs two rungs (e.g. ANNOUNCED and LIVE). Ids stay E1..En so debate citations still match.
  const quotes = [...p.evidence.reduce((m, e, i) => {
    const k = `${e.quote}|${e.article?.url ?? ''}`;
    const g = m.get(k) ?? { e, ids: [] as string[], layers: [] as string[] };
    g.ids.push(evId(i)); if (!g.layers.includes(e.layer)) g.layers.push(e.layer);
    return m.set(k, g);
  }, new Map<string, { e: ProjectDetail['evidence'][number]; ids: string[]; layers: string[] }>()).values()];
  const count: Partial<Record<Tab, string>> = {
    Evidence: `${quotes.length} quote${quotes.length === 1 ? '' : 's'}`, Power: p.power_facts?.length ? `${p.power_facts.length} fact${p.power_facts.length === 1 ? '' : 's'}` : undefined,
    'Claim checks': `${p.mentions.length} article${p.mentions.length === 1 ? '' : 's'}`,
  };
  const topRung = Math.max(...p.ladder.map((l, i) => (l.verified ? i : -1)));

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <PhantomNav />
        <button onClick={() => nav('/phantom')} style={{ ...pill('ghost'), marginBottom: 12, padding: '6px 14px' }}><Icon name="back" size={15} />All projects</button>

        {/* Header */}
        <div style={{ ...card, display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16, padding: '1.5rem' }}>
          <div style={{ flex: 1, minWidth: 300 }}>
            <h1 style={{ margin: 0, fontSize: '2rem', lineHeight: 1.2, fontFamily: display, fontWeight: 600, color: colors.ink }}>{p.name}</h1>
            <div style={{ color: colors.textMuted, fontSize: 14, marginTop: 6, lineHeight: 1.6 }}>
              {p.developer || 'Developer unknown'} · {[p.city, p.state, p.country].filter(Boolean).join(', ') || 'location unknown'} ·{' '}
              <b style={{ color: colors.ink }}>{fmtMW(p.capacity_mw)}</b>{p.capacity_basis && p.capacity_basis !== 'unknown' ? ` (${BASIS[p.capacity_basis] || p.capacity_basis})` : ''}
              <br />Target year: {p.target_year || 'not stated'} · Power supplier: {p.power_partner || 'not named in the news'}
              {p.ai_density && <> · <Chip color={colors.blueDeep}>Built for AI</Chip></>}
            </div>
            <div style={{ marginTop: 12, fontSize: 16, fontFamily: display, color: scoreColor(p.reality_score), fontWeight: 600 }}>{verdict(p)}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <div style={{ textAlign: 'center' }}>
              <Gauge s={p.reality_score} />
              <div style={{ fontSize: 12, color: colors.textMuted, maxWidth: 150 }}>{isLive(p) ? 'operating: the score is capped below 100% for later phases' : 'chance it reaches construction'}</div>
            </div>
            <div style={{ background: colors.bgInput, borderRadius: 16, padding: '12px 16px', minWidth: 150 }}>
              <div style={{ fontSize: 12.5, color: colors.textMuted }}>Reality-weighted</div>
              <div style={{ fontSize: '1.7rem', fontWeight: 700, color: colors.ink, fontVariantNumeric: 'tabular-nums' }}>{fmtMW(p.reality_mw)}</div>
              <div style={{ fontSize: 12, color: colors.textMuted }}>of {fmtMW(p.capacity_mw)} announced</div>
            </div>
          </div>
        </div>

        {/* Weakest assumption */}
        {/* peach only when the project is at risk: a calm, already-live project should not look alarming */}
        <div style={{ ...card, ...(p.reality_score < 0.7 ? { background: colors.peachTint, borderColor: colors.peach } : {}), marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: p.reality_score < 0.7 ? colors.peachDeep : colors.textMuted }}>{isLive(p) ? 'What is still open' : 'Weakest assumption: what most needs to be true for this to be built'}</div>
          <div style={{ marginTop: 4, fontSize: 15.5, color: colors.ink, lineHeight: 1.5 }}>{p.weakest_assumption}</div>
          <Feedback key={p.id} kind="project" subject={p.id} />
        </div>

        {/* Tabs */}
        <div role="tablist" aria-label="Project dossier" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          {TABS.map((t, i) => (
            <button key={t} ref={(el) => { tabRefs.current[i] = el; }} role="tab" id={`tab-${i}`} aria-selected={tab === t} aria-controls="tabpanel" tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)} onKeyDown={(e) => onTabKey(e, i)}
              style={{ ...pill(tab === t ? 'primary' : 'ghost'), fontWeight: tab === t ? 600 : 500 }}>
              {t}{count[t] ? <span style={{ color: tab === t ? colors.ink : colors.textMuted, fontWeight: 500, fontSize: 12 }}>({count[t]})</span> : null}
            </button>
          ))}
        </div>

        <div role="tabpanel" id="tabpanel" aria-labelledby={`tab-${TABS.indexOf(tab)}`}>
          {tab === 'Evidence' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={card}>
                <H note="each rung is reached only when a verified quote says so">Evidence ladder</H>
                <ol style={{ display: 'flex', gap: 4, listStyle: 'none', margin: 0, padding: 0 }}>
                  {p.ladder.map((l, i) => {
                    const c = STAGE_COLORS[l.layer] || colors.blueDeep;
                    const skipped = !l.verified && i < topRung;   // a later rung is proven, so this one happened; the news just never said so
                    return (
                      <li key={l.layer} style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ height: 10, borderRadius: radii.pill, background: l.verified ? c : skipped ? `repeating-linear-gradient(90deg, ${c}66 0 6px, transparent 6px 10px)` : colors.lavender }} />
                        <div style={{ fontSize: 12.5, marginTop: 6, color: l.verified ? colors.ink : colors.textMuted, fontWeight: l.verified ? 600 : 400 }}>
                          {l.layer.charAt(0) + l.layer.slice(1).toLowerCase()}
                          <span style={{ display: 'block', fontSize: 11.5, fontWeight: 400, color: colors.textMuted }}>{l.verified ? 'verified' : skipped ? 'passed, no direct quote' : 'not yet'}</span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {p.ladder.some((l, i) => !l.verified && i < topRung) && <div style={{ ...mutedSmall, fontSize: 13, marginTop: 10 }}>Striped rungs: a later rung is verified, so these steps must have happened, but no article said so directly.</div>}
                {isLive(p) && <div style={{ ...mutedSmall, fontSize: 13, marginTop: 6 }}>Live means at least one phase is operating. {fmtMW(p.capacity_mw)} can be the whole campus, including phases not built yet.</div>}
              </div>

              <div style={card}>
                <H note="every quote was found word for word in its article, and its sentence names this project or its place">Verified evidence</H>
                {p.evidence.length === 0 && <div style={mutedSmall}>No verified stage evidence yet, only the announcement itself.</div>}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {quotes.map(({ e, ids, layers }) => (
                    <figure key={ids[0]} style={{ margin: 0, borderLeft: `3px solid ${colors.blue}`, paddingLeft: 16 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <b style={{ fontSize: 12.5, color: colors.textMuted }}>{ids.join(' · ')}</b>{layers.map((l) => <StagePill key={l} stage={l} />)}
                      </div>
                      <blockquote style={{ margin: '6px 0 4px', fontSize: 15, fontFamily: display, lineHeight: 1.55, color: colors.ink }}>“{e.quote}”</blockquote>
                      <figcaption style={{ fontSize: 12.5, color: colors.textMuted }}>
                        {e.article ? (
                          <>— <a href={e.article.url} target="_blank" rel="noreferrer" style={{ color: colors.blueDeep, fontWeight: 600 }}>{e.article.source}</a>
                            {e.date && `, ${e.date.slice(0, 10)}`} · {e.article.title.slice(0, 90)}{e.article.text_kind === 'summary' ? ' (headline only)' : ''}</>
                        ) : e.date?.slice(0, 10)}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'Power' && <PowerCard power={p.power} facts={p.power_facts} capacityMw={p.capacity_mw} partner={p.power_partner} />}

          {tab === 'Why this score' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr)', gap: 16 }}>
              <div style={card}>
                <H note="a starting chance for the highest rung, then named adjustments; +1 on the log-odds scale multiplies the odds by about 2.7">Why this score</H>
                {p.score_breakdown.map((b, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderBottom: `1px solid ${colors.border}`, fontSize: 13.5 }}>
                    <div><div style={{ color: colors.ink }}>{b.term}</div><div style={{ fontSize: 12.5, color: colors.textMuted }}>{b.why}</div></div>
                    <div style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: b.delta == null ? colors.ink : b.delta > 0 ? colors.blueDeep : colors.peachDeep, whiteSpace: 'nowrap' }}>
                      {b.delta == null ? `prior ${Math.round((b.value || 0) * 100)}%` : `${b.delta > 0 ? '+' : ''}${b.delta} logit`}
                    </div>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontWeight: 600, color: colors.ink }}><span>Reality score</span><ScorePill s={p.reality_score} /></div>
              </div>
              <div style={card}>
                <H>Warnings</H>
                {p.anomalies.length === 0 && <div style={mutedSmall}>Nothing unusual detected.</div>}
                {p.anomalies.map((a, i) => (
                  <div key={i} style={{ fontSize: 13.5, marginBottom: 10, display: 'flex', gap: 8, alignItems: 'flex-start', color: colors.ink, lineHeight: 1.5 }}>
                    <Chip color={a.severity === 'high' ? colors.peachDeep : colors.textMuted}>{a.severity === 'high' ? 'serious' : a.severity === 'medium' ? 'check' : 'note'}</Chip>
                    <span>{a.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'Investigator' && <InvestigatorCard projectId={p.id} weakest={p.weakest_assumption} onDone={() => id && phantom.project(id).then(setP).catch(() => undefined)} />}

          {tab === 'Bull vs Bear' && (
            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <H note="an optimist (bull) and a sceptic (bear), two AI agents, argue from the evidence only; claims without a citation are thrown away">Bull vs Bear</H>
                <button onClick={() => runDebate(!!p.debate)} disabled={debating || p.evidence.length === 0} style={{ ...pill('primary'), opacity: debating || p.evidence.length === 0 ? 0.6 : 1 }}>
                  <Icon name="play" size={14} />{debating ? 'Agents debating…' : p.debate ? 'Re-run debate' : 'Run debate'}
                </button>
              </div>
              {p.debate ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                    {([['Bull: it will be built', p.debate.bull, colors.blueTint, colors.blueDeep], ['Bear: it is at risk', p.debate.bear, colors.peachTint, colors.peachDeep]] as const).map(([title, pts, bg, fg]) => (
                      <div key={title} style={{ background: bg, borderRadius: 16, padding: 14 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: fg, marginBottom: 8 }}>{title}</div>
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          {pts.map((pt, i) => (
                            <li key={i} style={{ fontSize: 13.5, marginBottom: 8, lineHeight: 1.5, color: colors.ink }}>
                              {pt.claim} <span style={{ fontSize: 12, color: colors.textMuted }}>{pt.cites.length ? `[${pt.cites.join(', ')}]` : pt.from_missing_evidence ? '[missing evidence]' : ''}</span>
                            </li>
                          ))}
                        </ul>
                        {pts.length === 0 && <div style={mutedSmall}>No cited arguments survived.</div>}
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: 14, padding: 14, borderRadius: 16, background: vTone.bg }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: vTone.fg }}>Judge: {p.debate.verdict.charAt(0) + p.debate.verdict.slice(1).toLowerCase()}</div>
                    <div style={{ fontSize: 14, marginTop: 6, color: colors.ink, lineHeight: 1.55 }}>{p.debate.reasoning}</div>
                    <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 6 }}><b>Watch for:</b> {p.debate.watch_for}</div>
                  </div>
                </>
              ) : (
                <div style={mutedSmall}>{p.evidence.length === 0 ? 'There is no verified evidence to argue from yet.' : 'Not debated yet. The debate explains the score; it never changes it.'}</div>
              )}
            </div>
          )}

          {tab === 'Who to call' && (
            <div style={card}>
              <H note="for each kind of supplier, how worth calling this project is now, 0 to 100 (higher is better)">Who should call this project</H>
              {Object.keys(p.call_segments || {}).length === 0 && <div style={mutedSmall}>No segment scored for this project.</div>}
              {Object.entries(p.call_segments || {}).sort((a, b) => b[1].priority - a[1].priority).map(([k, s]) => (
                <div key={k} style={{ marginBottom: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: colors.ink }}><span>{s.segment}</span><b style={{ fontVariantNumeric: 'tabular-nums' }}>{s.priority}</b></div>
                  <div style={{ height: 8, background: colors.lavender, borderRadius: radii.pill, margin: '5px 0' }}><div style={{ width: `${s.priority}%`, height: '100%', background: colors.blue, borderRadius: radii.pill }} /></div>
                  <div style={{ fontSize: 12.5, color: colors.textMuted }}>{s.reasons.join(' · ')}</div>
                </div>
              ))}
            </div>
          )}

          {tab === 'Claim checks' && (
            <div style={card}>
              <H note="the verifier's verdict on every claim, per article">How every claim was checked</H>
              <div style={{ ...mutedSmall, fontSize: 12.5, margin: '-6px 0 8px' }}>✓ the claim was found in the article · ✗ it was not, so it is ignored · “found by rule”: a stage the fixed rules found in the text without the AI model.</div>
              {p.mentions.length === 0 && <div style={mutedSmall}>No mentions.</div>}
              {p.mentions.map((m, i) => (
                <div key={i} style={{ padding: '12px 0', borderTop: i ? `1px solid ${colors.border}` : undefined }}>
                  <div style={{ fontSize: 13.5 }}>
                    {m.article ? <a href={m.article.url} target="_blank" rel="noreferrer" style={{ color: colors.blueDeep }}>{m.article.source}: {m.article.title.slice(0, 90)}</a> : 'article'}
                    <span style={{ color: colors.textMuted }}> · {Math.round(m.verified_ratio * 100)}% of claims verified</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {Object.entries(m.verification).filter(([k, v]) => k !== 'events' && k !== 'mined' && v && typeof v === 'object').map(([k, v]: [string, any]) => (
                      <Chip key={k} title={v.why} color={v.ok ? colors.blueDeep : colors.peachDeep}>{v.ok ? '✓' : '✗'} {claimName(k)}</Chip>
                    ))}
                    {(m.verification.events || []).map((e: any, j: number) => (
                      <Chip key={`e${j}`} title={e.why} color={e.ok ? colors.blueDeep : colors.peachDeep}>{e.ok ? '✓' : '✗'} event: {e.layer}</Chip>
                    ))}
                    {(m.verification.mined || []).map((l: string, j: number) => (
                      <Chip key={`m${j}`} color={colors.textMuted} title="Found by the rule-based miner">found by rule: {l.toLowerCase()}</Chip>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
