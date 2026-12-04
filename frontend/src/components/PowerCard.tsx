/**
 * Phantom Hunter — the power dossier of one project.
 *
 * A one-line diagram (supplier → connection → campus, with anything generated on site),
 * coloured by grid position, then every power fact with the sentence it came from.
 */
import { colors } from '../styles/tokens';
import { card, H, Chip } from './phantomUi';
import { fmtMW, type GridPosition, type PowerBrief, type PowerFact } from '../services/phantom';

/** Grid position on the palette: deep blue = secured, powder blue = on the way, peach = no public evidence. `fill` for bars, `text` is text-safe. */
export const GRID_FILL: Record<GridPosition, string> = {
  ENERGIZED: colors.blueDeep, AGREEMENT: '#5A85C6', POWER_DEAL: colors.blue, UNDER_CONSTRUCTION: '#B9D3F5', APPLIED: '#CFCDEB', NO_EVIDENCE: colors.peach,
};
export const GRID_TEXT: Record<GridPosition, string> = {
  ENERGIZED: colors.blueDeep, AGREEMENT: colors.blueDeep, POWER_DEAL: colors.blueDeep, UNDER_CONSTRUCTION: colors.blueDeep, APPLIED: colors.textMuted, NO_EVIDENCE: colors.peachDeep,
};

const FIELD_LABEL: Record<string, string> = {
  grid: 'Grid position', utility: 'Supplier', grid_kv: 'Voltage (kV)', grid_mva: 'Contracted MVA', substation: 'Substation', onsite: 'On-site generation',
  renewable: 'Renewable procurement', cooling: 'Cooling', rack_kw: 'Rack density (kW)', pue: 'PUE', water: 'Water', contractor: 'Contractor', equipment: 'Equipment', financier: 'Financier / investor',
};

function Node({ x, title, lines, fill, dashed }: { x: number; title: string; lines: string[]; fill: string; dashed?: boolean }) {
  return (
    <g transform={`translate(${x} 18)`}>
      <rect width={190} height={78} rx={16} fill={dashed ? colors.white : `${fill}33`} stroke={dashed ? colors.textDark : fill} strokeWidth={1.5} strokeDasharray={dashed ? '5 4' : undefined} />
      <text x={14} y={22} fontSize="11" fontWeight="600" fill={colors.textMuted}>{title}</text>
      {lines.slice(0, 3).map((l, i) => <text key={i} x={14} y={42 + i * 15} fontSize="12" fontWeight={i === 0 ? 600 : 400} fill={i === 0 ? colors.ink : colors.textMuted}>{l.length > 26 ? `${l.slice(0, 25)}…` : l}</text>)}
    </g>
  );
}

export default function PowerCard({ power, facts, capacityMw, partner }: { power?: Partial<PowerBrief>; facts?: PowerFact[]; capacityMw: number | null; partner: string | null }) {
  const pos = (power?.grid_position || 'NO_EVIDENCE') as GridPosition;
  const known = pos !== 'NO_EVIDENCE';
  const supplier = power?.utilities?.[0] || partner;
  const conn = [power?.grid_kv && `${power.grid_kv} kV`, power?.grid_mva && `${power.grid_mva} MVA`].filter(Boolean) as string[];
  const connLines = [...conn, power?.substation ? `${power.substation} substation` : ''].filter(Boolean);
  const campus = [fmtMW(capacityMw), ...(power?.onsite?.length ? [`on site: ${power.onsite.join(', ')}`] : []), ...(power?.cooling?.length ? [power.cooling.slice(0, 2).join(', ')] : [])];
  const list = facts || [];
  const wire = known ? colors.blueDeep : colors.textDark;
  return (
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <H note="what the sources say about power, cooling and who is building it">Power dossier</H>
        <Chip color={GRID_TEXT[pos]}>{power?.grid_label || 'No public evidence of power'}</Chip>
      </div>
      <svg viewBox="0 0 760 116" style={{ width: '100%', display: 'block' }} role="img" aria-label={`Power path: supplier ${supplier || 'not named'}, connection ${connLines.join(', ') || 'no detail'}, campus ${campus.join(', ')}`}>
        <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill={wire} /></marker></defs>
        <Node x={4} title="Supplier" lines={supplier ? [supplier, ...(power?.utilities || []).slice(1, 3)] : ['not named', 'in public sources']} fill={colors.blue} dashed={!supplier} />
        <line x1={198} y1={57} x2={280} y2={57} stroke={wire} strokeWidth={2} strokeDasharray={power?.secured ? undefined : '6 5'} markerEnd="url(#arr)" />
        <Node x={285} title="Connection" lines={connLines.length ? connLines : ['no detail published']} fill={colors.blue} dashed={!connLines.length} />
        <line x1={479} y1={57} x2={561} y2={57} stroke={wire} strokeWidth={2} strokeDasharray={power?.secured ? undefined : '6 5'} markerEnd="url(#arr)" />
        <Node x={566} title="Campus" lines={campus} fill={GRID_FILL[pos]} />
        {/* the label sits on the wire into the campus: "secured" between two unknown boxes read as a contradiction */}
        <text x={520} y={44} textAnchor="middle" fontSize="10.5" fill={colors.textMuted}>{power?.secured ? 'supply secured' : 'not evidenced'}</text>
        {power?.secured && !supplier && !connLines.length && <text x={520} y={80} textAnchor="middle" fontSize="10" fill={colors.textMuted}>details not published</text>}
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0 4px' }}>
        {(power?.renewable || []).map((x) => <Chip key={x} color={colors.blueDeep} title="Renewable procurement">Renewable: {x}</Chip>)}
        {power?.rack_kw && <Chip color={colors.textMuted}>{power.rack_kw} kW per rack</Chip>}
        {power?.pue && <Chip color={colors.textMuted}>PUE {power.pue}</Chip>}
        {(power?.water || []).map((x) => <Chip key={x} color={colors.textMuted}>{x}</Chip>)}
        {(power?.contractors || []).map((x) => <Chip key={x} color={colors.textMuted} title="Contractor">Contractor: {x}</Chip>)}
        {(power?.financiers || []).map((x) => <Chip key={x} color={colors.textMuted} title="Financier / investor">Financier: {x}</Chip>)}
      </div>
      {power?.basis_quote && (
        <div style={{ fontSize: 13, color: colors.textMuted, margin: '8px 0 4px', lineHeight: 1.55 }}>
          Grid position based on: <i style={{ color: colors.ink }}>“{power.basis_quote.length > 260 ? `${power.basis_quote.slice(0, 257)}…` : power.basis_quote}”</i>
        </div>
      )}
      {list.length === 0 ? (
        <div style={{ color: colors.textMuted, fontSize: 13.5, marginTop: 8, lineHeight: 1.55 }}>
          {known ? 'No supplier, voltage, substation or cooling detail is stated in the sources. The grid position above comes from the stage evidence.'
            : "The sources say nothing specific about this project's power. That is not proof it has none: supply agreements are often never announced. It is the first thing a filing would settle."}
        </div>
      ) : (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {list.map((f, i) => (
            <figure key={i} style={{ margin: 0, borderLeft: `3px solid ${f.planned ? colors.lavender : colors.blue}`, paddingLeft: 14 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, color: colors.textMuted }}>{FIELD_LABEL[f.field] || f.field}</span>
                <b style={{ fontSize: 13.5, color: colors.ink }}>{String(f.value)}</b>
                {f.planned && <Chip title="Stated as a plan or design intent, not as done">planned</Chip>}
              </div>
              <blockquote style={{ margin: '4px 0 0', fontSize: 13.5, color: colors.ink, lineHeight: 1.55, fontStyle: 'italic' }}>“{f.quote}”</blockquote>
              {f.article && <figcaption style={{ fontSize: 12.5, marginTop: 3 }}><a href={f.article.url} target="_blank" rel="noreferrer" style={{ color: colors.blueDeep }}>{f.article.source} — {f.article.title.slice(0, 80)}</a></figcaption>}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
