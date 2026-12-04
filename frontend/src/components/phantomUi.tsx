/**
 * Phantom Hunter — shared building blocks for every page
 * (cards, page head, stat tiles, chips, sliders, icons, the view list). One place, so every page reads the same.
 *
 * Palette: Powder Blue #8DB9F0, Soft Lavender White #E9E8F8, Warm Sunset Peach #F5B69E.
 * The three are fills only; text is ink (#1F2147) or the deep shades in styles/tokens.ts.
 */
import { useEffect, useRef, useState } from 'react';
import { colors, radii, shadow } from '../styles/tokens';
import { CommandBar, Tour } from './PhantomCommand';
import { phantom } from '../services/phantom';

export const mono = "'JetBrains Mono', monospace";
export const display = "'Source Serif 4', Georgia, serif";   // page titles and findings
export const sans = "'Inter', -apple-system, sans-serif";
export const card: React.CSSProperties = { background: colors.bgCard, border: '1px solid rgba(255,255,255,0.7)', borderRadius: radii.lg, padding: '1.25rem', boxShadow: shadow, backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' };

/** Pill buttons. `primary` = powder blue with ink text, `accent` = peach (one per screen at most), `ghost` = white. */
export const pill = (kind: 'primary' | 'accent' | 'ghost' = 'ghost'): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: radii.pill, cursor: 'pointer',
  fontSize: 13, fontWeight: 600, fontFamily: 'inherit', color: colors.ink, whiteSpace: 'nowrap',
  background: kind === 'primary' ? colors.blue : kind === 'accent' ? colors.peach : colors.white,
  border: kind === 'ghost' ? `1px solid ${colors.borderLight}` : '1px solid transparent',
});

/** Spread on a box that opens something: click, Enter and Space all work, and Tab reaches it. */
export const press = (go: () => void) => ({
  onClick: go, role: 'button' as const, tabIndex: 0,
  onKeyDown: (e: React.KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } },
});

/** Line icons (24px grid, stroke = currentColor). */
const ICONS: Record<string, string> = {
  overview: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  explore: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 010 18M12 3a14 14 0 000 18',
  power: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  time: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 3',
  whatif: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  calibration: 'M4 20L20 4M4 4v16h16M8 14l3-3 3 2 4-5',
  workbench: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  play: 'M7 5l12 7-12 7V5z',
  out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  back: 'M15 6l-6 6 6 6',
};
export function Icon({ name, size = 18 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name] || ''} />
    </svg>
  );
}

/** Every view, in rail order. The rail (DashboardLayout) and the command bar read from here. */
export const VIEWS = [
  { path: '/phantom', label: 'Overview', icon: 'overview', hint: 'Announced vs real' },
  { path: '/phantom/explore', label: 'Explore', icon: 'explore', hint: 'Every project on the globe' },
  { path: '/phantom/power', label: 'Power', icon: 'power', hint: 'Who has a grid position' },
  { path: '/phantom/time', label: 'Time machine', icon: 'time', hint: 'Replay 2019 → today' },
  { path: '/phantom/what-if', label: 'What-if', icon: 'whatif', hint: 'Argue with the model' },
  { path: '/phantom/calibration', label: 'Calibration', icon: 'calibration', hint: 'Was the score right?' },
  { path: '/phantom/workbench', label: 'Workbench', icon: 'workbench', hint: 'Score a list · review merges' },
];

const TERMS = [
  ['MW, GW', 'Megawatt and gigawatt: the electric power a data centre can use. 1 GW = 1,000 MW. A 100 MW site is large.'],
  ['Phantom', 'A project that was announced but shows little sign of being built (score below 45%).'],
  ['Reality score', 'The estimated chance that a project reaches construction.'],
  ['Reality-weighted MW', 'Announced MW multiplied by the reality score.'],
  ['LIVE', 'At least one phase is operating. The MW shown can be the whole campus, including phases not built yet.'],
  ['PPA', 'Power purchase agreement: a contract to buy electricity for years.'],
  ['Log-odds', 'A way to add and subtract evidence: +1 means the odds of being built grow about 2.7 times.'],
  ['AUC', 'How well a score ranks: 0.5 is a coin toss, 1.0 is perfect.'],
  ['Brier score', 'The average squared error of a probability. Lower is better; always saying 50% gives 0.25.'],
  ['Priors', 'The starting chance for each rung of the ladder, before the project’s own evidence moves it up or down.'],
  ['IPP', 'Independent power producer: a company that builds power plants and sells the electricity.'],
  ['kV, MVA', 'Kilovolt is the voltage of a grid line; MVA is how much a transformer or substation can carry (roughly MW).'],
  ['TNB, CRESS', 'Tenaga Nasional Berhad, Malaysia’s grid company. CRESS is its scheme for buying green power from a third party.'],
  ['Grid agreement', 'A signed contract with the grid company to connect and supply the site: the step that makes power real.'],
  ['Sources', 'How many different publishers report the project. Two pages from one website count once.'],
  ['Agents', 'Small programs, some using a local AI model, that each do one job: find news, read it, check it, score it.'],
];
export function Glossary() {
  return (
    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px 24px', margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
      {TERMS.map(([t, d]) => <div key={t}><dt style={{ fontWeight: 600, color: colors.ink }}>{t}</dt><dd style={{ margin: 0, color: colors.textMuted }}>{d}</dd></div>)}
    </dl>
  );
}

/** A small drop-down that closes on an outside click or Escape. `label` is the button text. */
export function Menu({ label, width = 270, children }: { label: string; width?: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.open) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } };
    document.addEventListener('click', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); };
  }, []);
  return (
    <details ref={ref} style={{ position: 'relative' }}>
      <summary aria-haspopup="true" style={{ ...pill('ghost'), listStyle: 'none', color: colors.textMuted, fontWeight: 500 }}>{label} <span aria-hidden="true">▾</span></summary>
      <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, width, maxHeight: '70vh', overflowY: 'auto', background: colors.white, borderRadius: 16, boxShadow: shadow, border: `1px solid ${colors.border}`, padding: 6 }}>
        {children}
      </div>
    </details>
  );
}

export const menuItem: React.CSSProperties = { background: 'none', border: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '8px 12px', borderRadius: 10, fontSize: 13.5, color: colors.ink, textDecoration: 'none' };
export const menuHead = (first = true): React.CSSProperties => ({ fontSize: 12, color: colors.textMuted, padding: first ? '6px 12px 2px' : '10px 12px 2px', borderTop: first ? undefined : `1px solid ${colors.border}`, marginTop: first ? 0 : 6 });

/** Top bar of every page: search (Ctrl+K), the tour, the words used, and downloads (plus any page's own actions).
 *  Navigation itself lives in the left rail. */
export function PhantomNav({ actions }: { actions?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', marginBottom: 14, position: 'relative', zIndex: 30 }}>
      <CommandBar />
      <Tour />
      <Menu label="Words" width={420}><div style={{ padding: '8px 12px' }}><Glossary /></div></Menu>
      <Menu label="Actions">
        <div style={menuHead()}>Download the data</div>
        <a href={phantom.exportXlsxUrl} download style={menuItem} title="Formatted workbook: KPIs, filterable tables, analysis and charts. Opens in Excel or Google Sheets"><Icon name="download" size={16} />Excel workbook</a>
        <a href={phantom.exportCsvUrl('projects')} download style={menuItem} title="Projects table as CSV (comma-separated text), for Google Sheets or Power BI"><Icon name="download" size={16} />Projects as CSV (plain table)</a>
        {actions}
      </Menu>
    </div>
  );
}

/** Page hero: the title on a powder-blue → lavender → peach "sky" band. `visual` sits on the right (a ring, actions). */
export function PageHead({ kicker, title, children, visual }: { kicker: string; title: string; children?: React.ReactNode; visual?: React.ReactNode }) {
  return (
    <section style={{ position: 'relative', overflow: 'hidden', marginBottom: 20, borderRadius: 32, padding: '30px 34px',
      background: 'linear-gradient(115deg, #8DB9F0 0%, #BCD3F6 32%, #E9E8F8 62%, #F5B69E 100%)', boxShadow: shadow,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
      {/* soft light shapes, like clouds in the sky band */}
      <span aria-hidden="true" style={{ position: 'absolute', width: 340, height: 340, borderRadius: '50%', right: '22%', top: -170, background: 'rgba(255,255,255,0.35)', filter: 'blur(6px)' }} />
      <span aria-hidden="true" style={{ position: 'absolute', width: 220, height: 220, borderRadius: '50%', left: -60, bottom: -120, background: 'rgba(255,255,255,0.28)' }} />
      <div style={{ position: 'relative', flex: '1 1 420px', minWidth: 0 }}>
        <span style={{ display: 'inline-block', fontSize: 12.5, fontWeight: 600, color: colors.ink, background: 'rgba(255,255,255,0.6)', borderRadius: radii.pill, padding: '4px 12px', backdropFilter: 'blur(6px)' }}>{kicker}</span>
        <h1 style={{ margin: '12px 0 8px', fontSize: 'clamp(1.9rem, 2.6vw, 2.7rem)', lineHeight: 1.1, fontWeight: 700, fontFamily: display, color: colors.ink, letterSpacing: '-0.01em', maxWidth: 820 }}>{title}</h1>
        {children && <div style={{ color: '#2C2F5E', fontSize: 15.5, maxWidth: 720, lineHeight: 1.6 }}>{children}</div>}
      </div>
      {visual && <div style={{ position: 'relative', flexShrink: 0 }}>{visual}</div>}
    </section>
  );
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts the leading number of `text` up from 0 ("58 GW", "86.7%", "118 · 18 · 274"); the rest stays as written. */
export function CountUp({ text, ms = 900 }: { text: string; ms?: number }) {
  const m = /^([\d,]*\.?\d+)(.*)$/s.exec(text);
  const target = m ? Number(m[1].replace(/,/g, '')) : NaN;
  const decimals = m && m[1].includes('.') ? m[1].split('.')[1].length : 0;
  const [v, setV] = useState(Number.isFinite(target) && !reduced() ? 0 : target);
  const done = useRef(false);
  useEffect(() => {
    if (!Number.isFinite(target) || reduced()) { setV(target); return; }
    const t0 = performance.now(); const from = done.current ? v : 0; let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(from + (target - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(step); else done.current = true; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return <>{text}</>;
  const shown = v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: m[1].includes(',') });
  return <>{shown}{m[2]}</>;
}

/** Big two-part ring: `share` in powder blue (real), the rest in peach (phantom). Draws itself on load. */
export function Ring({ share, label, sub, size = 190 }: { share: number; label: string; sub?: string; size?: number }) {
  const r = 42, c = 2 * Math.PI * r;
  const [k, setK] = useState(reduced() ? 1 : 0);
  useEffect(() => { if (reduced()) return; const t = setTimeout(() => setK(1), 80); return () => clearTimeout(t); }, []);
  return (
    <div style={{ width: size, height: size, position: 'relative' }} role="img" aria-label={`${Math.round(share * 100)}% ${label}`}>
      <svg viewBox="0 0 100 100" width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx="50" cy="50" r={r} fill="rgba(255,255,255,0.55)" stroke={colors.peach} strokeWidth="11" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={colors.blueDeep} strokeWidth="11" strokeLinecap="round"
          strokeDasharray={`${c * share * k} ${c}`} style={{ transition: 'stroke-dasharray 1.2s cubic-bezier(.2,.7,.2,1)' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div style={{ fontSize: size * 0.2, fontWeight: 800, color: colors.ink, letterSpacing: '-0.03em', lineHeight: 1 }}><CountUp text={`${Math.round(share * 100)}%`} /></div>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: colors.ink, marginTop: 4 }}>{label}</div>
          {sub && <div style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2, maxWidth: size * 0.6 }}>{sub}</div>}
        </div>
      </div>
    </div>
  );
}

/** A number tile. `tone` tints the tile: blue = real/verified, peach = phantom/unverified. The number counts up. */
export function Stat({ label, value, sub, color, tone, small }: { label: string; value: string; sub?: string; color?: string; tone?: 'blue' | 'peach'; small?: boolean }) {
  const bg = tone === 'blue' ? 'linear-gradient(160deg, rgba(141,185,240,0.42), rgba(255,255,255,0.75))'
    : tone === 'peach' ? 'linear-gradient(160deg, rgba(245,182,158,0.5), rgba(255,255,255,0.75))' : colors.bgCard;
  return (
    <div className="ph-lift" style={{ ...card, background: bg, flex: 1, minWidth: 170 }}>
      <div style={{ fontSize: 13, fontWeight: 500, color: colors.textMuted }}>{label}</div>
      <div style={{ fontSize: small ? '1.6rem' : '2.3rem', fontWeight: small ? 700 : 800, color: color || colors.ink, marginTop: 4, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}><CountUp text={value} /></div>
      {sub && <div style={{ fontSize: 13, color: colors.textMuted, marginTop: 4, lineHeight: 1.45 }}>{sub}</div>}
    </div>
  );
}

/** Section heading inside a card; `note` is the plain-words explanation after it. */
export const H = ({ children, note }: { children: React.ReactNode; note?: string }) => (
  <h2 style={{ fontWeight: 600, fontSize: 17, marginBottom: 12, color: colors.ink }}>{children}{note && <span style={{ fontSize: 13, color: colors.textMuted, fontWeight: 400 }}> — {note}</span>}</h2>
);

/** Small label. Pass a text-safe colour (STAGE_COLORS, scoreColor or a token); the fill is a light tint of it. */
export function Chip({ children, color = colors.textMuted, title }: { children: React.ReactNode; color?: string; title?: string }) {
  return <span title={title} style={{ fontSize: 11.5, fontWeight: 600, color, background: `${color}14`, border: `1px solid ${color}33`, borderRadius: radii.pill, padding: '2px 9px', letterSpacing: '0.02em', whiteSpace: 'nowrap' }}>{children}</span>;
}

/** A labelled range input that shows its value and how far it has moved from a reference. */
export function Slider({ label, value, min, max, step, base, onChange, format }: { label: string; value: number; min: number; max: number; step: number; base: number; onChange: (v: number) => void; format: (v: number) => string }) {
  const moved = Math.abs(value - base) > step / 2;
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, marginBottom: 4 }}>
        <span style={{ color: moved ? colors.ink : colors.textMuted, fontWeight: moved ? 600 : 400 }}>{label}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', color: moved ? colors.peachDeep : colors.textMuted }}>{format(value)}{moved && <span style={{ color: colors.textDim }}> (was {format(base)})</span>}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={format(value)} onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: '100%', accentColor: moved ? colors.peach : colors.blue, cursor: 'pointer' }} />
      <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: colors.textDim, marginTop: -2 }}><span>{format(min)}</span><span>{format(max)}</span></div>
    </label>
  );
}

export const Loading = ({ what }: { what: string }) => <div style={{ ...card, color: colors.textMuted }}>Loading {what}…</div>;
export const Fail = ({ msg }: { msg: string }) => <div role="alert" style={{ ...card, background: colors.peachTint, borderColor: colors.peach, color: colors.peachDeep }}>{msg}</div>;
