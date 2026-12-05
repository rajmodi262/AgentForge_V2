/**
 * Phantom Hunter — the Investigator on one project: start it, watch each step arrive.
 */
import { useEffect, useRef, useState } from 'react';
import { colors } from '../styles/tokens';
import { card, H, pill, Icon } from './phantomUi';
import { bench, pct, WS_BASE, type TraceStep } from '../services/phantom';

export default function InvestigatorCard({ projectId, weakest, onDone }: { projectId: string; weakest: string | null; onDone: () => void }) {
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'failed'>('idle');
  const [err, setErr] = useState('');
  const ws = useRef<WebSocket | null>(null);
  useEffect(() => () => ws.current?.close(), []);

  const start = async () => {
    setErr(''); setSteps([]); setStatus('running');
    try {
      const r = await bench.investigate(projectId);
      const sock = new WebSocket(`${WS_BASE}${r.websocket_url}`);
      ws.current = sock;
      sock.onmessage = (ev) => {
        const d = JSON.parse(ev.data);
        for (const e of d.type === 'catchup' ? d.events : [d]) {
          if (e.type === 'investigator_step') setSteps((s) => [...s, e as TraceStep]);
          if (e.type === 'hunt_finished') { setStatus(e.status === 'completed' ? 'done' : 'failed'); sock.close(); onDone(); }
        }
      };
    } catch (e) { setErr((e as Error).message); setStatus('idle'); }
  };

  return (
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <H note="one agent goes after this project's weakest assumption, then stops on its own">Investigator</H>
        <button onClick={start} disabled={status === 'running'} style={{ ...pill('primary'), cursor: status === 'running' ? 'wait' : 'pointer', opacity: status === 'running' ? 0.6 : 1 }}>
          <Icon name="play" size={14} />{status === 'running' ? 'Investigating…' : steps.length ? 'Investigate again' : 'Investigate'}
        </button>
      </div>
      {status === 'idle' && !steps.length && <div style={{ fontSize: 13.5, color: colors.textMuted, lineHeight: 1.55 }}>It will try to settle: <i>{weakest || 'the weakest assumption'}</i>. It searches free news sources and reads them with the same checks as the hunt, using a free AI model (online on the live site, or on your own computer when run locally). It takes a few minutes; you can leave the page and come back.</div>}
      {err && <div style={{ color: colors.error, fontSize: 13 }}>{err}</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
        {steps.map((s, i) => {
          const r = s.result as Record<string, number | string> | string | null;
          return (
            <div key={i} style={{ borderLeft: `3px solid ${s.action === 'stop' ? colors.lavender : s.action.startsWith('search') ? colors.peach : colors.blue}`, paddingLeft: 12 }}>
              <div style={{ fontSize: 13 }}><span style={{ fontSize: 12, fontWeight: 600, color: colors.textMuted }}>Step {s.step}</span> {s.thought}</div>
              <div style={{ fontSize: 12.5, color: colors.blueDeep, fontWeight: 600, marginTop: 2 }}>{s.action}</div>
              {r && typeof r === 'object' && (
                <div style={{ fontSize: 12.5, color: colors.textMuted, marginTop: 2 }}>
                  {r.results} results · {r.new_articles} new articles · {r.read} read · {r.mentions} verified mentions{r.score_after != null && <> · score now <b style={{ color: colors.ink }}>{pct(Number(r.score_after))}</b></>}
                </div>
              )}
              {typeof r === 'string' && <div style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>{r}</div>}
            </div>
          );
        })}
        {status === 'running' && <div style={{ fontSize: 12.5, color: colors.textMuted }} role="status">working…</div>}
        {status === 'failed' && <div style={{ fontSize: 12, color: colors.error }}>The investigation failed — see the server log.</div>}
      </div>
    </div>
  );
}
