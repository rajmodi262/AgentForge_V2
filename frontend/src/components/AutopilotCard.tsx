/** The last autopilot session: what the agent chose to do, why, and what came of it. */
import { useEffect, useState } from 'react';
import { colors, radii } from '../styles/tokens';
import { phantom, type PilotSession } from '../services/phantom';

export default function AutopilotCard() {
  const [s, setS] = useState<PilotSession | null>(null);
  useEffect(() => { phantom.autopilot().then((r) => setS(r.sessions[0] || null)).catch(() => undefined); }, []);
  if (!s) return null;
  return (
    <div style={{ background: colors.bgCard, border: `1px solid ${colors.border}`, borderRadius: radii.lg, padding: '1.25rem', marginBottom: 16 }}>
      <div style={{ fontWeight: 600, marginBottom: 10 }}>🤖 Autopilot <span style={{ fontSize: 11.5, color: colors.textDim, fontWeight: 400 }}>— last session {s.started_at?.slice(0, 10)}, {s.status}</span></div>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
        {(s.log || []).map((x, i) => (
          <li key={i} style={{ marginBottom: 6 }}>
            <b>{x.tool}{x.target && ` · ${x.target}`}</b> <span style={{ color: colors.textMuted }}>{x.reason}</span>
            <div style={{ color: colors.textDim, fontSize: 12 }}>→ {x.result || 'running…'}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
