/**
 * Phantom Hunter — Ctrl+K command bar and the 90-second guided tour.
 *
 * Command bar: jump to any project (name, developer, city) or view, or ask the tracker a
 * question and read the cited answer in place.
 * Tour: walks a first-time reviewer through every view with one sentence each, then stops.
 * Its step lives in sessionStorage so it survives the page changes it causes.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';   // fixed overlays escape any transformed page wrapper
import { useLocation, useNavigate } from 'react-router-dom';
import { colors, shadow } from '../styles/tokens';
import { Icon, pill } from './phantomUi';   // circular with phantomUi, safe: both are only used at render time
import { DEMO, matches, phantom, fmtMW, scoreColor, type ChatAnswer, type PhProject } from '../services/phantom';

const VIEWS = [
  { path: '/phantom', label: 'Overview', hint: 'announced vs real, who to call' },
  { path: '/phantom/explore', label: 'Explore', hint: 'every project on the globe and map' },
  { path: '/phantom/power', label: 'Power', hint: 'secured vs unsecured grid position' },
  { path: '/phantom/time', label: 'Time machine', hint: 'replay 2019 → today, or replay a prediction' },
  { path: '/phantom/what-if', label: 'What-if', hint: 'move the priors and weights' },
  { path: '/phantom/calibration', label: 'Calibration lab', hint: 'was the score right?' },
  { path: '/phantom/workbench', label: 'Workbench', hint: 'score a list · review merges' },
];

let cache: PhProject[] | null = null;   // one fetch per page load, shared by every command bar

export function CommandBar() {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PhProject[]>(cache || []);
  const [sel, setSel] = useState(0);
  const [answer, setAnswer] = useState<ChatAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);   // focus goes back here on close

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!open) { (opener.current as HTMLElement | null)?.focus?.(); return; }
    opener.current = document.activeElement;
    setQ(''); setAnswer(null); setSel(0);
    setTimeout(() => input.current?.focus(), 0);
    if (!cache) phantom.projects('?limit=1000').then((r) => { cache = r.projects; setItems(r.projects); }).catch(() => undefined);
  }, [open]);

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    const views = VIEWS.filter((v) => !t || v.label.toLowerCase().includes(t)).map((v) => ({ kind: 'view' as const, key: v.path, label: v.label, sub: v.hint, go: () => nav(v.path) }));
    // relevance first: the name starts with the words, then the name contains them, then only the developer or place does;
    // within each, the higher reality score first
    const rank = (p: PhProject) => { const n = p.name.toLowerCase(); return n.startsWith(t) ? 0 : n.includes(t) ? 1 : 2; };
    const hits = t.length < 2 ? [] : items.filter((p) => matches(p, t)).sort((a, b) => rank(a) - rank(b) || b.reality_score - a.reality_score);
    const projects = hits.slice(0, 8)
      .map((p) => ({ kind: 'project' as const, key: p.id, label: p.name, sub: `${[p.developer, [p.city, p.state].filter((x, i, a) => x && a.indexOf(x) === i).join(', ') || p.country].filter(Boolean).join(' · ')} · ${fmtMW(p.capacity_mw)}`, score: p.reality_score, go: () => nav(`/phantom/${p.id}`) }));
    const more = hits.length > 8 ? [{ kind: 'all' as const, key: 'all', label: `See all ${hits.length} matching projects in the table`, sub: 'opens the Overview with this filter', go: () => nav(`/phantom?find=${encodeURIComponent(q.trim())}`) }] : [];
    const askIt = t.length >= 1 && !DEMO ? [{ kind: 'ask' as const, key: 'ask', label: `Ask the tracker: “${q.trim()}”`, sub: 'answered from verified evidence, with sources', go: () => undefined }] : [];
    return [...projects, ...more, ...views, ...askIt];
  }, [q, items, nav]);

  const run = async (i: number) => {
    const r = results[i];
    if (!r) return;
    if (r.kind === 'ask') {
      setAsking(true); setAnswer(null);
      try { setAnswer(await phantom.ask(q.trim())); } catch (e) { setAnswer({ answer: `Error: ${(e as Error).message}`, sources: [] }); }
      setAsking(false);
      return;
    }
    r.go(); setOpen(false);
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} title="Search projects and views, or ask a question (Ctrl+K)"
        style={{ ...pill(), color: colors.textMuted, fontWeight: 500 }}>
        <Icon name="search" size={16} />Search <span style={{ fontSize: 11.5, color: colors.textMuted, background: colors.lavender, borderRadius: 6, padding: '1px 6px', marginLeft: 4 }}>Ctrl K</span>
      </button>
    );
  }
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Command bar" onClick={() => setOpen(false)}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(31,33,71,0.28)', backdropFilter: 'blur(4px)', display: 'flex', justifyContent: 'center', paddingTop: '12vh' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(640px, calc(100vw - 32px))', maxHeight: '70vh', display: 'flex', flexDirection: 'column', background: colors.white, border: `1px solid ${colors.border}`, borderRadius: 22, boxShadow: '0 24px 64px rgba(31,33,71,0.22)', overflow: 'hidden' }}>
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); setAnswer(null); }} aria-label="Search or ask"
          role="combobox" aria-expanded={results.length > 0} aria-controls="cmd-list" aria-autocomplete="list" aria-activedescendant={results[sel] ? `cmd-${sel}` : undefined} placeholder={DEMO ? 'Project, developer, city or view' : 'Project, developer, city, view, or a question'}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            if (e.key === 'Enter') run(sel);
            if (e.key === 'Tab' && !answer) e.preventDefault();   // keep focus inside the dialog; arrows move the choice
          }}
          style={{ padding: '16px 18px', fontSize: 16, background: 'transparent', border: 'none', borderBottom: `1px solid ${colors.border}`, color: colors.ink, outline: 'none', fontFamily: 'inherit' }} />
        <div style={{ overflowY: 'auto', padding: 6 }}>
         <div role="listbox" id="cmd-list" aria-label="Results">
          {results.map((r, i) => (
            <div key={r.key} id={`cmd-${i}`} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => run(i)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 14, cursor: 'pointer', background: i === sel ? colors.blueTint : 'transparent' }}>
              <span style={{ fontSize: 12, color: colors.textMuted, width: 54 }}>{{ project: 'Project', all: 'Table', view: 'Page', ask: 'Ask' }[r.kind]}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, color: colors.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</div>
                <div style={{ fontSize: 12.5, color: colors.textMuted }}>{r.sub}</div>
              </span>
              {'score' in r && <span title="Reality score: chance it gets built" style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: scoreColor(r.score) }}>{Math.round(r.score * 100)}% likely</span>}
            </div>
          ))}
          {!results.length && <div style={{ padding: 14, color: colors.textMuted, fontSize: 13.5 }}>Nothing matches.</div>}
         </div>
          {(asking || answer) && (
            <div role="status" style={{ margin: 8, padding: 14, borderRadius: 16, background: colors.bgCardHover, color: colors.ink, fontSize: 14, lineHeight: 1.6 }}>
              {asking ? <span style={{ color: colors.textMuted }}>Reading the evidence… a local AI model sorts the question first, usually about 20 seconds.</span> : (
                <>
                  <div style={{ whiteSpace: 'pre-line' }}>{answer!.answer}</div>
                  {answer!.sources.map((s) => (
                    <button key={s.id} onClick={() => { nav(`/phantom/${s.project_id}`); setOpen(false); }} style={{ display: 'block', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontFamily: 'inherit', fontSize: 13, color: colors.blueDeep, cursor: 'pointer', marginTop: 4 }}>[{s.id}] {s.name}</button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  , document.body);
}

// ───────────── guided tour ─────────────
// Three stops: the finding, how it came about, whether to trust it. `spot` is the part of the page the step is about.
const TOUR = [
  { path: '/phantom', spot: 'section', ms: 15000, title: 'Announced is not real', text: 'This band adds up every data centre someone announced. Blue is how much the evidence says will be built; peach is the rest. The table below lists every project.' },
  { path: '/phantom/time', spot: 'section', ms: 15000, title: 'Watch it happen', text: 'Press play: projects appear when first reported and climb only when verified evidence is published. Most never leave the first rung.' },
  { path: '/phantom/calibration', spot: 'section', ms: 15000, title: 'Was it right?', text: 'History replayed: what the score said with only the news of the day, against what happened. It sizes the pipeline well; it cannot yet pick single winners before construction.' },
];
const KEY = 'phantomTourStep';
let heading: string | null = null;   // where the tour itself is going; any other page means the user left

function readStep(): number | null {
  try { const v = sessionStorage.getItem(KEY); return v == null ? null : Number(v); } catch { return null; }
}
function writeStep(v: number | null) {
  try { if (v == null) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, String(v)); } catch { /* private mode: the tour just stops */ }
}

export function Tour() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [step, setStep] = useState<number | null>(readStep);
  const [held, setHeld] = useState(false);   // pointer or focus on the card pauses it (WCAG 2.2.1)
  const s = step != null ? TOUR[step] : null;

  const go = (n: number | null) => {
    writeStep(n);
    if (n != null) { heading = TOUR[n].path; nav(TOUR[n].path); }
    setStep(n);
  };
  useEffect(() => {
    if (!s) return;
    if (pathname !== s.path) {
      if (heading !== s.path) { writeStep(null); setStep(null); }
      return;
    }
    heading = null;
    const el = document.querySelector('main ' + s.spot) || document.querySelector(s.spot);
    el?.classList.add('ph-tour-spot');
    const unspot = () => el?.classList.remove('ph-tour-spot');
    if (held) return unspot;
    const id = setTimeout(() => {
      const next = step! + 1 < TOUR.length ? step! + 1 : null;
      go(next);
    }, s.ms);
    return () => { clearTimeout(id); unspot(); };
  }, [s, step, pathname, held]);  // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) {
    return (
      <button onClick={() => go(0)} title="A 45-second walk through three pages"
        style={{ ...pill(), color: colors.textMuted, fontWeight: 500 }}><Icon name="play" size={16} />Tour</button>
    );
  }
  return (<>
    {/* the button stays in the bar while the tour runs, so the top bar does not jump */}
    <button onClick={() => go(null)} style={{ ...pill(), color: colors.textMuted, fontWeight: 500 }}><Icon name="play" size={16} />End tour</button>
    {createPortal(
    <div role="region" aria-label="Guided tour" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      style={{ position: 'fixed', right: 24, bottom: 24, zIndex: 900, width: 'min(380px, calc(100vw - 32px))', padding: '16px 18px', borderRadius: 22, background: colors.blue, color: colors.ink, boxShadow: shadow }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: colors.ink }}>Tour, step {step! + 1} of {TOUR.length}{held ? ' · paused' : ''}</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={() => go(step! + 1 < TOUR.length ? step! + 1 : null)} style={{ ...pill(), padding: '5px 14px', fontSize: 12.5, minWidth: 64, justifyContent: 'center' }}>{step! + 1 < TOUR.length ? 'Next' : 'Finish'}</button>
          <button onClick={() => go(null)} style={{ ...pill(), padding: '5px 14px', fontSize: 12.5, background: 'transparent', border: `1px solid ${colors.borderHover}` }}>End tour</button>
        </div>
      </div>
      <div aria-live="polite">
        <div style={{ fontWeight: 700, fontSize: 15, marginTop: 6 }}>{s.title}</div>
        <div style={{ fontSize: 14, color: colors.ink, marginTop: 4, lineHeight: 1.55 }}>{s.text}</div>
      </div>
      <div style={{ height: 4, background: 'rgba(255,255,255,0.6)', borderRadius: 2, marginTop: 10, overflow: 'hidden' }}>
        <div key={`${step}-${held}`} style={{ height: '100%', background: colors.blueDeep, animation: held ? 'none' : `tourbar ${s.ms}ms linear forwards`, width: held ? 0 : undefined }} />
      </div>
      <style>{'@keyframes tourbar { from { width: 0 } to { width: 100% } } @media (prefers-reduced-motion: reduce) { [style*="tourbar"] { animation: none !important; width: 100% } }'}</style>
    </div>
  , document.body)}
  </>);
}
