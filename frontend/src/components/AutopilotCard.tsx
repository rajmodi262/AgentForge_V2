/** The last autopilot session: what the agent chose to do, why, and what came of it. */
import { useEffect, useState } from 'react';
import { colors } from '../styles/tokens';
import { phantom, type PilotSession } from '../services/phantom';
import { card, H } from './phantomUi';

export default function AutopilotCard() {
  const [s, setS] = useState<PilotSession | null>(null);
  useEffect(() => { phantom.autopilot().then((r) => setS(r.sessions[0] || null)).catch(() => undefined); }, []);
  if (!s) return null;
  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <H note={`last session ${s.started_at?.slice(0, 10)}, ${s.status}`}>Autopilot chose its own next steps</H>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.6, color: colors.ink }}>
        {(s.log || []).map((x, i) => (
          <li key={i} style={{ marginBottom: 8 }}>
            <b>{x.tool}{x.target && ` · ${x.target}`}</b> <span style={{ color: colors.textMuted }}>{x.reason}</span>
            <div style={{ color: colors.textDim, fontSize: 12.5 }}>→ {x.result || 'running…'}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
