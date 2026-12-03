/** "Was this useful?" — one click, plus an optional note on what was wrong. Stored for the team to read. */
import { useState } from 'react';
import { colors } from '../styles/tokens';
import { phantom, DEMO } from '../services/phantom';

const btn: React.CSSProperties = { padding: '3px 10px', borderRadius: 8, border: `1px solid ${colors.border}`, background: 'transparent', color: colors.textMuted, cursor: 'pointer', fontSize: 12, fontFamily: 'inherit' };

export default function Feedback({ kind, subject }: { kind: 'answer' | 'project'; subject: string }) {
  const [state, setState] = useState<'ask' | 'why' | 'done'>('ask');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  if (DEMO) return null;

  const send = async (useful: boolean) => {
    try { await phantom.feedback(kind, subject, useful, note.trim()); setState('done'); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10, fontSize: 12, color: colors.textDim }}>
      {state === 'done' ? <span role="status">Thank you, saved.</span> : state === 'ask' ? (
        <>
          {kind === 'answer' ? 'Was this answer useful?' : 'Does this look right to you?'}
          <button style={btn} onClick={() => send(true)}>Yes</button>
          <button style={btn} onClick={() => setState('why')}>No</button>
        </>
      ) : (
        <>
          <input autoFocus aria-label="What was wrong?" placeholder="What was wrong? (optional)" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send(false)}
            style={{ flex: 1, minWidth: 200, padding: '4px 8px', background: colors.bgInput, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: 8, fontSize: 12.5 }} />
          <button style={btn} onClick={() => send(false)}>Send</button>
        </>
      )}
      {err && <span role="alert" style={{ color: colors.error }}>{err}</span>}
    </div>
  );
}
